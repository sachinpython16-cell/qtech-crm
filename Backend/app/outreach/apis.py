import logging
import queue
import smtplib
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import timedelta
from types import SimpleNamespace
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse
from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import now_utc, settings
from app.database import SessionLocal
from app.company.models import Company
from app.contact.models import ContactPerson
from app.interaction.models import InteractionLog
from app.mail_settings.apis import get_or_create_mail_config, open_smtp_client
from app.mail_settings.models import EmailTemplate
from app.mail_settings.oauth import (
    _read_env_value,
    get_active_oauth_sender,
    refresh_oauth_access_token,
    send_via_oauth_provider,
)
from app.outreach import models, schema
from app.outreach.mailer import (
    build_full_html_and_plain,
    build_personalized_mime_message,
    get_sender_address,
    interpolate_variables,
)

logger = logging.getLogger("uvicorn.error")

MAX_BULK_SEND_WORKERS = 4
DB_BATCH_COMMIT_SIZE = 4


def _validate_mail_config_ready(config: Any) -> None:
    """Ensures active mail transport (OAuth or SMTP) has required credentials before queuing."""
    if config.auth_mode == "oauth":
        try:
            get_active_oauth_sender(config)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            )
    elif not config.smtp_host or not config.smtp_username or not config.smtp_password_encrypted:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="SMTP settings are incomplete. Please configure SMTP host, username, and password in Mail Settings.",
        )


def _build_mail_config_snapshot(config: Any) -> SimpleNamespace:
    """Creates a thread-safe plain Python snapshot of mail configuration attributes."""
    return SimpleNamespace(
        auth_mode=config.auth_mode,
        from_name=config.from_name,
        from_email=config.from_email,
        reply_to=config.reply_to,
        signature=config.signature,
        include_unsubscribe_link=config.include_unsubscribe_link,
        smtp_host=config.smtp_host,
        smtp_port=config.smtp_port,
        smtp_username=config.smtp_username,
        smtp_password_encrypted=config.smtp_password_encrypted,
        smtp_encryption=config.smtp_encryption,
        google_email=config.google_email,
        microsoft_email=config.microsoft_email,
    )


def get_daily_quota_status(db: Session, user_id: int) -> schema.QuotaStatusResponse:
    """Calculates sent emails in the current UTC day against configured daily limit."""
    config = get_or_create_mail_config(db, user_id)
    now = now_utc()
    day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

    sent_today = (
        db.query(func.count(models.OutreachRecipientLog.id))
        .join(
            models.OutreachCampaign,
            models.OutreachRecipientLog.campaign_id == models.OutreachCampaign.id,
        )
        .filter(models.OutreachCampaign.user_id == user_id)
        .filter(models.OutreachRecipientLog.status == "sent")
        .filter(models.OutreachRecipientLog.sent_at >= day_start)
        .scalar()
        or 0
    )
    remaining = max(0, config.daily_sending_limit - sent_today)
    return schema.QuotaStatusResponse(
        daily_limit=config.daily_sending_limit,
        sent_today=sent_today,
        remaining_today=remaining,
    )


def compute_campaign_progress(campaign: models.OutreachCampaign) -> int:
    """Returns completion percentage [0..100] based on processed recipient logs."""
    if campaign.total_recipients <= 0:
        return 100
    processed = campaign.sent_count + campaign.failed_count + campaign.skipped_count
    return min(100, round((processed / campaign.total_recipients) * 100))


def _resolve_tracking_base_url(request_base_url: Optional[str] = None) -> str:
    """Resolves public base URL for open/click tracking pixels without leaking localhost URLs."""
    env_url = (
        _read_env_value("PUBLIC_BASE_URL")
        or getattr(settings, "PUBLIC_BASE_URL", "")
        or ""
    ).strip().rstrip("/")
    if env_url.startswith(("http://", "https://")):
        return env_url

    req_url = (request_base_url or "").strip().rstrip("/")
    if req_url.startswith(("http://", "https://")):
        host = (urlparse(req_url).hostname or "").lower()
        if host and host not in ("localhost", "127.0.0.1", "0.0.0.0"):
            return req_url
    return ""


def get_tracking_status() -> schema.TrackingStatusResponse:
    """Returns whether live external open/click pixel tracking is currently active."""
    base = _resolve_tracking_base_url()
    return schema.TrackingStatusResponse(
        tracking_enabled=bool(base),
        public_base_url=base,
    )


def _resolve_followup_content(
    db: Session,
    user_id: int,
    followup_template_id: Optional[int],
    followup_subject: Optional[str],
    followup_body_html: Optional[str],
) -> Tuple[Optional[int], str, str]:
    """Resolves Template B subject & HTML from direct fields or a saved EmailTemplate."""
    subj = (followup_subject or "").strip()
    body = (followup_body_html or "").strip()

    if followup_template_id and (not subj or not body):
        tmpl = (
            db.query(EmailTemplate)
            .filter(EmailTemplate.id == followup_template_id)
            .filter(EmailTemplate.user_id == user_id)
            .filter(EmailTemplate.deleted_at.is_(None))
            .first()
        )
        if not tmpl:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected Template B follow-up template was not found.",
            )
        subj = subj or tmpl.subject.strip()
        body = body or tmpl.body

    if not subj or not body:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Template B subject and body content are required when follow-up mode is enabled.",
        )
    return followup_template_id, subj, body


def serialize_campaign(
    campaign: models.OutreachCampaign,
) -> schema.OutreachCampaignResponse:
    return schema.OutreachCampaignResponse(
        id=campaign.id,
        user_id=campaign.user_id,
        template_id=campaign.template_id,
        subject=campaign.subject,
        body_html=campaign.body_html,
        status=campaign.status,
        total_recipients=campaign.total_recipients,
        sent_count=campaign.sent_count,
        failed_count=campaign.failed_count,
        skipped_count=campaign.skipped_count,
        opened_count=campaign.opened_count or 0,
        followup_mode=campaign.followup_mode or "none",
        followup_template_id=campaign.followup_template_id,
        followup_subject=campaign.followup_subject,
        followup_body_html=campaign.followup_body_html,
        followup_delay_minutes=campaign.followup_delay_minutes or 0,
        followup_sent_count=campaign.followup_sent_count or 0,
        parent_campaign_id=campaign.parent_campaign_id,
        error_message=campaign.error_message,
        created_at=campaign.created_at,
        completed_at=campaign.completed_at,
        progress_percent=compute_campaign_progress(campaign),
        logs=[schema.OutreachRecipientLogResponse.model_validate(l) for l in campaign.logs],
    )


def serialize_campaign_summary(
    campaign: models.OutreachCampaign,
) -> schema.OutreachCampaignSummaryResponse:
    return schema.OutreachCampaignSummaryResponse(
        id=campaign.id,
        user_id=campaign.user_id,
        template_id=campaign.template_id,
        subject=campaign.subject,
        status=campaign.status,
        total_recipients=campaign.total_recipients,
        sent_count=campaign.sent_count,
        failed_count=campaign.failed_count,
        skipped_count=campaign.skipped_count,
        opened_count=campaign.opened_count or 0,
        followup_mode=campaign.followup_mode or "none",
        followup_template_id=campaign.followup_template_id,
        followup_subject=campaign.followup_subject,
        followup_delay_minutes=campaign.followup_delay_minutes or 0,
        followup_sent_count=campaign.followup_sent_count or 0,
        parent_campaign_id=campaign.parent_campaign_id,
        progress_percent=compute_campaign_progress(campaign),
        error_message=campaign.error_message,
        created_at=campaign.created_at,
        completed_at=campaign.completed_at,
    )


def create_and_start_bulk_campaign(
    db: Session,
    user_id: int,
    payload: schema.BulkSendRequest,
    background_tasks: BackgroundTasks,
) -> models.OutreachCampaign:
    """Validates recipients & mail configuration, records campaign logs, and launches background dispatch."""
    config = get_or_create_mail_config(db, user_id)
    _validate_mail_config_ready(config)

    followup_template_id = payload.followup_template_id
    followup_subject: Optional[str] = None
    followup_body_html: Optional[str] = None
    if payload.followup_mode in ("manual", "auto_on_read"):
        followup_template_id, followup_subject, followup_body_html = _resolve_followup_content(
            db,
            user_id,
            payload.followup_template_id,
            payload.followup_subject,
            payload.followup_body_html,
        )

    contacts = (
        db.query(ContactPerson)
        .filter(ContactPerson.user_id == user_id)
        .filter(ContactPerson.deleted_at.is_(None))
        .filter(ContactPerson.id.in_(payload.contact_ids))
        .all()
    )
    if not contacts:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No matching contacts found for this account.",
        )

    company_ids = {c.company_id for c in contacts if c.company_id}
    companies = (
        db.query(Company).filter(Company.id.in_(company_ids)).all() if company_ids else []
    )
    company_map = {comp.id: comp for comp in companies}

    reachable_count = sum(1 for c in contacts if c.email and c.email.strip())
    quota = get_daily_quota_status(db, user_id)
    if reachable_count > quota.remaining_today:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"Daily sending limit reached ({quota.sent_today}/{quota.daily_limit} sent today, "
                f"{quota.remaining_today} remaining). Adjust daily limit in Settings or send smaller batches."
            ),
        )

    campaign = models.OutreachCampaign(
        user_id=user_id,
        template_id=payload.template_id,
        subject=payload.subject.strip(),
        body_html=payload.body_html,
        status="queued",
        total_recipients=len(contacts),
        sent_count=0,
        failed_count=0,
        skipped_count=0,
        opened_count=0,
        followup_mode=payload.followup_mode,
        followup_template_id=followup_template_id,
        followup_subject=followup_subject,
        followup_body_html=followup_body_html,
        followup_delay_minutes=payload.followup_delay_minutes if payload.followup_mode == "auto_on_read" else 0,
        followup_sent_count=0,
    )
    db.add(campaign)
    db.flush()

    initial_followup_status = (
        "waiting_read" if payload.followup_mode in ("manual", "auto_on_read") else "none"
    )

    skipped_count = 0
    for contact in contacts:
        comp = company_map.get(contact.company_id)
        comp_name = comp.name if comp else "Unknown"
        email_clean = (contact.email or "").strip()

        if not email_clean:
            skipped_count += 1
            log_status = "skipped_no_email"
            err_msg = "Missing email address in CRM directory"
            token = None
            f_status = "none"
        else:
            log_status = "pending"
            err_msg = None
            token = uuid.uuid4().hex
            f_status = initial_followup_status

        db.add(
            models.OutreachRecipientLog(
                campaign_id=campaign.id,
                contact_id=contact.id,
                company_id=contact.company_id,
                contact_name=contact.name,
                company_name=comp_name,
                recipient_email=email_clean or None,
                step_number=1,
                tracking_token=token,
                status=log_status,
                error_message=err_msg,
                followup_status=f_status,
            )
        )

    campaign.skipped_count = skipped_count
    if reachable_count == 0:
        campaign.status = "completed"
        campaign.completed_at = now_utc()

    db.commit()
    db.refresh(campaign)

    tracking_base_url = _resolve_tracking_base_url(payload.tracking_base_url)

    if reachable_count > 0:
        background_tasks.add_task(
            process_bulk_campaign_task,
            campaign.id,
            user_id,
            payload.log_interactions,
            tracking_base_url,
        )

    return campaign


def _dispatch_single_recipient(
    job: Dict[str, Any],
    config_snapshot: SimpleNamespace,
    sender_address: Optional[str],
    oauth_provider: Optional[str],
    oauth_access_token: Optional[str],
    smtp_pool: Optional[queue.Queue],
    opened_smtp_clients: List[smtplib.SMTP],
    smtp_list_lock: threading.Lock,
) -> Dict[str, Any]:
    """Thread worker helper that builds & sends one personalized email via OAuth or pooled SMTP."""
    personalized_subject = interpolate_variables(
        job["subject_template"],
        contact_name=job["contact_name"],
        company_name=job["company_name"],
        designation=job["designation"],
        industry=job["industry"],
        email=job["recipient_email"],
    )
    personalized_html = interpolate_variables(
        job["body_html_template"],
        contact_name=job["contact_name"],
        company_name=job["company_name"],
        designation=job["designation"],
        industry=job["industry"],
        email=job["recipient_email"],
    )

    try:
        mime_msg = build_personalized_mime_message(
            config=config_snapshot,
            recipient_email=job["recipient_email"],
            recipient_name=job["contact_name"],
            subject=personalized_subject,
            body_html=personalized_html,
            tracking_token=job.get("tracking_token"),
            tracking_base_url=job.get("tracking_base_url") or "",
        )

        if config_snapshot.auth_mode == "oauth" and oauth_provider and oauth_access_token:
            full_html, _ = build_full_html_and_plain(
                config_snapshot,
                personalized_html,
                tracking_token=job.get("tracking_token"),
                tracking_base_url=job.get("tracking_base_url") or "",
            )
            send_via_oauth_provider(
                provider=oauth_provider,
                access_token=oauth_access_token,
                mime_msg=mime_msg,
                recipient_email=job["recipient_email"],
                subject=personalized_subject,
                html_body=full_html,
                reply_to=config_snapshot.reply_to,
            )
        else:
            assert smtp_pool is not None
            server = smtp_pool.get()
            try:
                if server is None:
                    server = open_smtp_client(config_snapshot, timeout=20)
                    with smtp_list_lock:
                        opened_smtp_clients.append(server)

                try:
                    server.sendmail(
                        sender_address or "",
                        [job["recipient_email"]],
                        mime_msg.as_string(),
                    )
                except (smtplib.SMTPServerDisconnected, OSError):
                    # Reconnect once if a pooled SMTP socket was closed by the remote server
                    try:
                        server.quit()
                    except Exception:
                        pass
                    server = open_smtp_client(config_snapshot, timeout=20)
                    with smtp_list_lock:
                        opened_smtp_clients.append(server)
                    server.sendmail(
                        sender_address or "",
                        [job["recipient_email"]],
                        mime_msg.as_string(),
                    )
            finally:
                smtp_pool.put(server)

        return {
            "log_id": job["log_id"],
            "contact_id": job["contact_id"],
            "company_id": job["company_id"],
            "contact_name": job["contact_name"],
            "recipient_email": job["recipient_email"],
            "personalized_subject": personalized_subject,
            "success": True,
            "sent_at": now_utc(),
            "error_message": None,
        }
    except Exception as exc:
        logger.warning(f"Failed sending to {job['recipient_email']}: {exc}")
        return {
            "log_id": job["log_id"],
            "contact_id": job["contact_id"],
            "company_id": job["company_id"],
            "contact_name": job["contact_name"],
            "recipient_email": job["recipient_email"],
            "personalized_subject": personalized_subject,
            "success": False,
            "sent_at": None,
            "error_message": str(exc),
        }


def _execute_concurrent_log_batch(
    db: Session,
    campaign: models.OutreachCampaign,
    config: Any,
    user_id: int,
    pending_logs: List[models.OutreachRecipientLog],
    subject_template: str,
    body_html_template: str,
    tracking_base_url: str = "",
    log_interactions: bool = True,
    interaction_prefix: str = "Bulk Outreach",
) -> None:
    """Shared concurrent mail dispatch engine used by Step 1 (Template A) and Step 2 (Template B)."""
    opened_smtp_clients: List[smtplib.SMTP] = []
    smtp_list_lock = threading.Lock()
    oauth_provider: Optional[str] = None
    oauth_access_token: Optional[str] = None
    config_snapshot = _build_mail_config_snapshot(config)
    worker_count = min(MAX_BULK_SEND_WORKERS, len(pending_logs))
    smtp_pool: Optional[queue.Queue] = None

    try:
        try:
            if config_snapshot.auth_mode == "oauth":
                oauth_provider, _, encrypted_rt = get_active_oauth_sender(config)
                oauth_access_token = refresh_oauth_access_token(oauth_provider, encrypted_rt)
            else:
                first_server = open_smtp_client(config_snapshot, timeout=20)
                opened_smtp_clients.append(first_server)
                smtp_pool = queue.Queue()
                smtp_pool.put(first_server)
                for _ in range(worker_count - 1):
                    smtp_pool.put(None)
        except Exception as exc:
            logger.error(f"Campaign #{campaign.id} mail auth failed: {exc}")
            parent_ids = {l.parent_log_id for l in pending_logs if l.parent_log_id}
            parent_map = (
                {
                    p.id: p
                    for p in db.query(models.OutreachRecipientLog)
                    .filter(models.OutreachRecipientLog.id.in_(parent_ids))
                    .all()
                }
                if parent_ids
                else {}
            )
            for log in pending_logs:
                log.status = "failed"
                log.error_message = str(exc)
                if log.step_number == 1:
                    campaign.failed_count += 1
                elif log.parent_log_id and log.parent_log_id in parent_map:
                    parent_map[log.parent_log_id].followup_status = "failed"
            if any(l.step_number == 1 for l in pending_logs):
                campaign.status = "failed"
                campaign.error_message = str(exc)
                campaign.completed_at = now_utc()
            db.commit()
            return

        contact_ids = {l.contact_id for l in pending_logs if l.contact_id}
        company_ids = {l.company_id for l in pending_logs if l.company_id}
        parent_log_ids = {l.parent_log_id for l in pending_logs if l.parent_log_id}

        contacts_map: Dict[int, ContactPerson] = (
            {
                c.id: c
                for c in db.query(ContactPerson).filter(ContactPerson.id.in_(contact_ids)).all()
            }
            if contact_ids
            else {}
        )
        companies_map: Dict[int, Company] = (
            {
                co.id: co
                for co in db.query(Company).filter(Company.id.in_(company_ids)).all()
            }
            if company_ids
            else {}
        )
        parent_logs_map: Dict[int, models.OutreachRecipientLog] = (
            {
                p.id: p
                for p in db.query(models.OutreachRecipientLog)
                .filter(models.OutreachRecipientLog.id.in_(parent_log_ids))
                .all()
            }
            if parent_log_ids
            else {}
        )
        logs_by_id: Dict[int, models.OutreachRecipientLog] = {l.id: l for l in pending_logs}

        jobs: List[Dict[str, Any]] = []
        for log in pending_logs:
            contact = contacts_map.get(log.contact_id) if log.contact_id else None
            company = companies_map.get(log.company_id) if log.company_id else None
            jobs.append(
                {
                    "log_id": log.id,
                    "contact_id": log.contact_id,
                    "company_id": log.company_id,
                    "contact_name": log.contact_name,
                    "company_name": company.name if company else log.company_name,
                    "designation": contact.designation if contact and contact.designation else "Leader",
                    "industry": company.industry if company and company.industry else "Enterprise",
                    "recipient_email": log.recipient_email or "",
                    "subject_template": subject_template,
                    "body_html_template": body_html_template,
                    "tracking_token": log.tracking_token,
                    "tracking_base_url": tracking_base_url,
                }
            )

        sender_address = get_sender_address(config_snapshot)
        today_date = now_utc().date()
        completed_since_commit = 0

        with ThreadPoolExecutor(max_workers=worker_count) as executor:
            futures = [
                executor.submit(
                    _dispatch_single_recipient,
                    job,
                    config_snapshot,
                    sender_address,
                    oauth_provider,
                    oauth_access_token,
                    smtp_pool,
                    opened_smtp_clients,
                    smtp_list_lock,
                )
                for job in jobs
            ]

            for future in as_completed(futures):
                result = future.result()
                log = logs_by_id[result["log_id"]]
                parent_log = (
                    parent_logs_map.get(log.parent_log_id)
                    if log.parent_log_id
                    else None
                )

                if result["success"]:
                    log.status = "sent"
                    log.sent_at = result["sent_at"]
                    log.error_message = None

                    if log.step_number == 1:
                        campaign.sent_count += 1
                    else:
                        campaign.followup_sent_count = (campaign.followup_sent_count or 0) + 1
                        if parent_log:
                            parent_log.followup_status = "sent"
                            parent_log.followup_sent_at = result["sent_at"]

                    contact = (
                        contacts_map.get(result["contact_id"])
                        if result["contact_id"]
                        else None
                    )
                    if contact:
                        contact.last_contacted_date = today_date

                    if log_interactions and result["company_id"]:
                        db.add(
                            InteractionLog(
                                user_id=user_id,
                                company_id=result["company_id"],
                                contact_person_id=result["contact_id"],
                                date=today_date,
                                interaction_type="Email Thread",
                                title=f"{interaction_prefix}: {result['personalized_subject'][:170]}",
                                details=(
                                    f"Sent personalized outreach email to "
                                    f"{result['contact_name']} ({result['recipient_email']})."
                                ),
                                logged_by=config_snapshot.from_name or "Outreach Mailer",
                            )
                        )
                else:
                    log.status = "failed"
                    log.error_message = result["error_message"]
                    if log.step_number == 1:
                        campaign.failed_count += 1
                    elif parent_log:
                        parent_log.followup_status = "failed"

                completed_since_commit += 1
                if completed_since_commit >= DB_BATCH_COMMIT_SIZE:
                    db.commit()
                    completed_since_commit = 0

        db.commit()
    finally:
        for client in opened_smtp_clients:
            try:
                client.quit()
            except Exception:
                pass


def process_bulk_campaign_task(
    campaign_id: int,
    user_id: int,
    log_interactions: bool = True,
    tracking_base_url: str = "",
) -> None:
    """Background worker that dispatches Step 1 (Template A) emails concurrently."""
    db = SessionLocal()
    try:
        campaign = (
            db.query(models.OutreachCampaign)
            .filter(models.OutreachCampaign.id == campaign_id)
            .first()
        )
        if not campaign:
            return

        config = get_or_create_mail_config(db, user_id)
        pending_step1_logs = [
            l for l in campaign.logs if l.status == "pending" and l.step_number == 1
        ]
        if not pending_step1_logs:
            if campaign.status != "completed":
                campaign.status = "completed"
                campaign.completed_at = now_utc()
                db.commit()
            return

        campaign.status = "processing"
        db.commit()

        _execute_concurrent_log_batch(
            db=db,
            campaign=campaign,
            config=config,
            user_id=user_id,
            pending_logs=pending_step1_logs,
            subject_template=campaign.subject,
            body_html_template=campaign.body_html,
            tracking_base_url=tracking_base_url,
            log_interactions=log_interactions,
            interaction_prefix="Bulk Outreach (Template A)"
            if campaign.followup_mode != "none"
            else "Bulk Outreach",
        )

        db.refresh(campaign)
        if campaign.status != "failed":
            campaign.status = "completed"
            campaign.completed_at = now_utc()
            db.commit()
    except Exception as exc:
        logger.error(f"Unexpected error in campaign #{campaign_id}: {exc}", exc_info=True)
        try:
            campaign_err = (
                db.query(models.OutreachCampaign)
                .filter(models.OutreachCampaign.id == campaign_id)
                .first()
            )
            if campaign_err and campaign_err.status == "processing":
                campaign_err.status = "failed"
                campaign_err.error_message = str(exc)
                campaign_err.completed_at = now_utc()
                db.commit()
        except Exception:
            pass
    finally:
        db.close()


def process_followup_batch_task(
    campaign_id: int,
    user_id: int,
    step2_log_ids: List[int],
    followup_subject: str,
    followup_body_html: str,
    log_interactions: bool = True,
    tracking_base_url: str = "",
) -> None:
    """Background worker that dispatches a batch of Step 2 (Template B) follow-up emails."""
    if not step2_log_ids:
        return
    db = SessionLocal()
    try:
        campaign = (
            db.query(models.OutreachCampaign)
            .filter(models.OutreachCampaign.id == campaign_id)
            .first()
        )
        if not campaign:
            return
        pending_step2_logs = (
            db.query(models.OutreachRecipientLog)
            .filter(models.OutreachRecipientLog.campaign_id == campaign_id)
            .filter(models.OutreachRecipientLog.step_number == 2)
            .filter(models.OutreachRecipientLog.id.in_(step2_log_ids))
            .filter(models.OutreachRecipientLog.status == "pending")
            .all()
        )
        if not pending_step2_logs:
            return

        config = get_or_create_mail_config(db, user_id)
        _execute_concurrent_log_batch(
            db=db,
            campaign=campaign,
            config=config,
            user_id=user_id,
            pending_logs=pending_step2_logs,
            subject_template=followup_subject,
            body_html_template=followup_body_html,
            tracking_base_url=tracking_base_url,
            log_interactions=log_interactions,
            interaction_prefix="Follow-up Outreach (Template B)",
        )
    except Exception as exc:
        logger.error(f"Unexpected error in Template B batch for campaign #{campaign_id}: {exc}", exc_info=True)
    finally:
        db.close()


def record_email_open(
    db: Session,
    tracking_token: str,
    is_click: bool = False,
) -> bool:
    """Records a read/open (and optional click) event and schedules Template B if auto_on_read is active."""
    log = (
        db.query(models.OutreachRecipientLog)
        .filter(models.OutreachRecipientLog.tracking_token == tracking_token)
        .first()
    )
    if not log or log.status != "sent":
        return False

    campaign = (
        db.query(models.OutreachCampaign)
        .filter(models.OutreachCampaign.id == log.campaign_id)
        .first()
    )
    now = now_utc()
    is_first_open = log.opened_at is None
    if is_first_open:
        log.opened_at = now
        if campaign and log.step_number == 1:
            db.query(models.OutreachCampaign).filter(
                models.OutreachCampaign.id == campaign.id
            ).update(
                {models.OutreachCampaign.opened_count: models.OutreachCampaign.opened_count + 1},
                synchronize_session=False,
            )

    log.last_opened_at = now
    log.open_count = (log.open_count or 0) + 1
    if is_click:
        log.click_count = (log.click_count or 0) + 1

    if (
        campaign
        and log.step_number == 1
        and campaign.followup_mode == "auto_on_read"
        and log.followup_status == "waiting_read"
        and campaign.followup_subject
        and campaign.followup_body_html
    ):
        delay_mins = max(0, int(campaign.followup_delay_minutes or 0))
        log.followup_status = "scheduled"
        log.followup_due_at = now + timedelta(minutes=delay_mins)

    db.commit()
    return True


def trigger_manual_followup(
    db: Session,
    campaign_id: int,
    user_id: int,
    payload: schema.ManualFollowUpRequest,
    background_tasks: BackgroundTasks,
) -> models.OutreachCampaign:
    """Manually sends Template B only to contacts who opened Template A and haven't received Template B yet."""
    campaign = get_campaign_by_id(db, campaign_id, user_id)
    if not campaign:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Outreach campaign not found"
        )

    config = get_or_create_mail_config(db, user_id)
    _validate_mail_config_ready(config)

    tmpl_id, f_subject, f_body = _resolve_followup_content(
        db=db,
        user_id=user_id,
        followup_template_id=payload.followup_template_id or campaign.followup_template_id,
        followup_subject=payload.followup_subject or campaign.followup_subject,
        followup_body_html=payload.followup_body_html or campaign.followup_body_html,
    )

    # Collect Step 1 logs that were sent, opened, and haven't been queued/sent Template B
    existing_step2_parent_ids = {
        l.parent_log_id
        for l in campaign.logs
        if l.step_number == 2 and l.parent_log_id and l.status in ("pending", "sent")
    }
    target_contact_set = set(payload.contact_ids) if payload.contact_ids else None

    eligible_logs = [
        l
        for l in campaign.logs
        if l.step_number == 1
        and l.status == "sent"
        and l.opened_at is not None
        and l.recipient_email
        and l.followup_status not in ("queued", "sent")
        and l.id not in existing_step2_parent_ids
        and (target_contact_set is None or l.contact_id in target_contact_set)
    ]

    if not eligible_logs:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No opened contacts waiting for Template B (either no one has read Template A yet or Template B was already sent).",
        )

    quota = get_daily_quota_status(db, user_id)
    if len(eligible_logs) > quota.remaining_today:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"Daily sending limit reached ({quota.sent_today}/{quota.daily_limit} sent today, "
                f"{quota.remaining_today} remaining)."
            ),
        )

    campaign.followup_template_id = tmpl_id
    campaign.followup_subject = f_subject
    campaign.followup_body_html = f_body
    if campaign.followup_mode == "none":
        campaign.followup_mode = "manual"

    step2_log_ids: List[int] = []
    for step1_log in eligible_logs:
        step1_log.followup_status = "queued"
        step1_log.followup_due_at = now_utc()
        step2_log = models.OutreachRecipientLog(
            campaign_id=campaign.id,
            contact_id=step1_log.contact_id,
            company_id=step1_log.company_id,
            contact_name=step1_log.contact_name,
            company_name=step1_log.company_name,
            recipient_email=step1_log.recipient_email,
            step_number=2,
            tracking_token=uuid.uuid4().hex,
            status="pending",
            followup_status="none",
            parent_log_id=step1_log.id,
        )
        db.add(step2_log)
        db.flush()
        step2_log_ids.append(step2_log.id)

    db.commit()
    db.refresh(campaign)

    tracking_base_url = _resolve_tracking_base_url(payload.tracking_base_url)
    background_tasks.add_task(
        process_followup_batch_task,
        campaign.id,
        user_id,
        step2_log_ids,
        f_subject,
        f_body,
        payload.log_interactions,
        tracking_base_url,
    )
    return campaign


def process_due_auto_followups_task(tracking_base_url: Optional[str] = None) -> int:
    """Periodic scheduler job: claims due auto_on_read Step 1 logs and dispatches Template B."""
    db = SessionLocal()
    dispatched_count = 0
    try:
        now = now_utc()
        due_logs = (
            db.query(models.OutreachRecipientLog)
            .filter(models.OutreachRecipientLog.step_number == 1)
            .filter(models.OutreachRecipientLog.status == "sent")
            .filter(models.OutreachRecipientLog.followup_status == "scheduled")
            .filter(models.OutreachRecipientLog.followup_due_at <= now)
            .order_by(models.OutreachRecipientLog.followup_due_at.asc())
            .all()
        )
        if not due_logs:
            return 0

        by_campaign: Dict[int, List[models.OutreachRecipientLog]] = {}
        for l in due_logs:
            by_campaign.setdefault(l.campaign_id, []).append(l)

        resolved_base = _resolve_tracking_base_url(tracking_base_url)

        for campaign_id, candidate_logs in by_campaign.items():
            campaign = (
                db.query(models.OutreachCampaign)
                .filter(models.OutreachCampaign.id == campaign_id)
                .first()
            )
            if (
                not campaign
                or campaign.followup_mode != "auto_on_read"
                or not campaign.followup_subject
                or not campaign.followup_body_html
            ):
                continue

            quota = get_daily_quota_status(db, campaign.user_id)
            if quota.remaining_today <= 0:
                continue

            config = get_or_create_mail_config(db, campaign.user_id)
            step2_logs: List[models.OutreachRecipientLog] = []

            for step1_log in candidate_logs[: quota.remaining_today]:
                if not step1_log.recipient_email:
                    continue

                # Skip if a Step 2 log was already created for this Step 1 log
                already_exists = (
                    db.query(models.OutreachRecipientLog.id)
                    .filter(models.OutreachRecipientLog.parent_log_id == step1_log.id)
                    .filter(models.OutreachRecipientLog.step_number == 2)
                    .filter(models.OutreachRecipientLog.status.in_(["pending", "sent"]))
                    .first()
                )
                if already_exists:
                    continue

                # Atomic claim guard to prevent duplicate dispatches across overlapping ticks
                claimed = (
                    db.query(models.OutreachRecipientLog)
                    .filter(models.OutreachRecipientLog.id == step1_log.id)
                    .filter(models.OutreachRecipientLog.followup_status == "scheduled")
                    .update(
                        {models.OutreachRecipientLog.followup_status: "queued"},
                        synchronize_session=False,
                    )
                )
                if not claimed:
                    continue

                step2_log = models.OutreachRecipientLog(
                    campaign_id=campaign.id,
                    contact_id=step1_log.contact_id,
                    company_id=step1_log.company_id,
                    contact_name=step1_log.contact_name,
                    company_name=step1_log.company_name,
                    recipient_email=step1_log.recipient_email,
                    step_number=2,
                    tracking_token=uuid.uuid4().hex,
                    status="pending",
                    followup_status="none",
                    parent_log_id=step1_log.id,
                )
                db.add(step2_log)
                step2_logs.append(step2_log)

            if not step2_logs:
                continue

            db.commit()
            for s2 in step2_logs:
                db.refresh(s2)

            _execute_concurrent_log_batch(
                db=db,
                campaign=campaign,
                config=config,
                user_id=campaign.user_id,
                pending_logs=step2_logs,
                subject_template=campaign.followup_subject,
                body_html_template=campaign.followup_body_html,
                tracking_base_url=resolved_base,
                log_interactions=True,
                interaction_prefix="Auto Follow-up (Template B)",
            )
            dispatched_count += len(step2_logs)
    except Exception as exc:
        logger.error(f"Auto follow-up scheduler tick failed: {exc}", exc_info=True)
    finally:
        db.close()

    return dispatched_count


def list_campaigns(
    db: Session, user_id: int, skip: int = 0, limit: int = 50
) -> Tuple[List[models.OutreachCampaign], int]:
    query = db.query(models.OutreachCampaign).filter(
        models.OutreachCampaign.user_id == user_id
    )
    total = query.count()
    items = (
        query.order_by(models.OutreachCampaign.created_at.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )
    return items, total


def get_campaign_by_id(
    db: Session, campaign_id: int, user_id: int
) -> Optional[models.OutreachCampaign]:
    return (
        db.query(models.OutreachCampaign)
        .filter(models.OutreachCampaign.id == campaign_id)
        .filter(models.OutreachCampaign.user_id == user_id)
        .first()
    )


def retry_failed_campaign(
    db: Session,
    campaign_id: int,
    user_id: int,
    background_tasks: BackgroundTasks,
) -> models.OutreachCampaign:
    """Re-queues only failed recipients of a completed/failed campaign without duplicating sent emails."""
    campaign = get_campaign_by_id(db, campaign_id, user_id)
    if not campaign:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Outreach campaign not found"
        )

    if campaign.status in ("queued", "processing"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Campaign is still running in the background.",
        )

    step1_failed = [
        l for l in campaign.logs if l.step_number == 1 and l.status == "failed" and l.recipient_email
    ]
    step2_failed = [
        l for l in campaign.logs if l.step_number == 2 and l.status == "failed" and l.recipient_email
    ]
    failed_logs = step1_failed + step2_failed
    if not failed_logs:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No failed recipients with email addresses found to retry.",
        )

    config = get_or_create_mail_config(db, user_id)
    _validate_mail_config_ready(config)

    quota = get_daily_quota_status(db, user_id)
    if len(failed_logs) > quota.remaining_today:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"Daily sending limit reached ({quota.sent_today}/{quota.daily_limit} sent today, "
                f"{quota.remaining_today} remaining)."
            ),
        )

    for log in failed_logs:
        log.status = "pending"
        log.error_message = None

    if step1_failed:
        campaign.failed_count = max(0, campaign.failed_count - len(step1_failed))
        campaign.status = "queued"
        campaign.error_message = None
        campaign.completed_at = None

    step2_parent_ids = {l.parent_log_id for l in step2_failed if l.parent_log_id}
    if step2_parent_ids:
        (
            db.query(models.OutreachRecipientLog)
            .filter(models.OutreachRecipientLog.id.in_(step2_parent_ids))
            .update({models.OutreachRecipientLog.followup_status: "queued"}, synchronize_session=False)
        )

    db.commit()
    db.refresh(campaign)

    tracking_base_url = _resolve_tracking_base_url()
    if step1_failed:
        background_tasks.add_task(
            process_bulk_campaign_task,
            campaign.id,
            user_id,
            True,
            tracking_base_url,
        )
    if step2_failed and campaign.followup_subject and campaign.followup_body_html:
        background_tasks.add_task(
            process_followup_batch_task,
            campaign.id,
            user_id,
            [l.id for l in step2_failed],
            campaign.followup_subject,
            campaign.followup_body_html,
            True,
            tracking_base_url,
        )
    return campaign
