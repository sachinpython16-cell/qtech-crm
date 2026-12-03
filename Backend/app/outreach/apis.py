import logging
import queue
import smtplib
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from types import SimpleNamespace
from typing import Any, Dict, List, Optional, Tuple
from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import now_utc
from app.database import SessionLocal
from app.company.models import Company
from app.contact.models import ContactPerson
from app.interaction.models import InteractionLog
from app.mail_settings.apis import get_or_create_mail_config, open_smtp_client
from app.mail_settings.oauth import (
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
    )
    db.add(campaign)
    db.flush()

    skipped_count = 0
    for contact in contacts:
        comp = company_map.get(contact.company_id)
        comp_name = comp.name if comp else "Unknown"
        email_clean = (contact.email or "").strip()

        if not email_clean:
            skipped_count += 1
            log_status = "skipped_no_email"
            err_msg = "Missing email address in CRM directory"
        else:
            log_status = "pending"
            err_msg = None

        db.add(
            models.OutreachRecipientLog(
                campaign_id=campaign.id,
                contact_id=contact.id,
                company_id=contact.company_id,
                contact_name=contact.name,
                company_name=comp_name,
                recipient_email=email_clean or None,
                status=log_status,
                error_message=err_msg,
            )
        )

    campaign.skipped_count = skipped_count
    if reachable_count == 0:
        campaign.status = "completed"
        campaign.completed_at = now_utc()

    db.commit()
    db.refresh(campaign)

    if reachable_count > 0:
        background_tasks.add_task(
            process_bulk_campaign_task,
            campaign.id,
            user_id,
            payload.log_interactions,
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
        )

        if config_snapshot.auth_mode == "oauth" and oauth_provider and oauth_access_token:
            full_html, _ = build_full_html_and_plain(config_snapshot, personalized_html)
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


def process_bulk_campaign_task(
    campaign_id: int,
    user_id: int,
    log_interactions: bool = True,
) -> None:
    """Background worker that dispatches personalized HTML emails concurrently via SMTP pool or OAuth APIs."""
    db = SessionLocal()
    opened_smtp_clients: List[smtplib.SMTP] = []
    smtp_list_lock = threading.Lock()
    oauth_provider: Optional[str] = None
    oauth_access_token: Optional[str] = None

    try:
        campaign = (
            db.query(models.OutreachCampaign)
            .filter(models.OutreachCampaign.id == campaign_id)
            .first()
        )
        if not campaign:
            return

        config = get_or_create_mail_config(db, user_id)
        pending_logs = [l for l in campaign.logs if l.status == "pending"]
        if not pending_logs:
            if campaign.status != "completed":
                campaign.status = "completed"
                campaign.completed_at = now_utc()
                db.commit()
            return

        campaign.status = "processing"
        db.commit()

        config_snapshot = _build_mail_config_snapshot(config)
        worker_count = min(MAX_BULK_SEND_WORKERS, len(pending_logs))
        smtp_pool: Optional[queue.Queue] = None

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
            logger.error(f"Campaign #{campaign_id} mail auth failed: {exc}")
            campaign.status = "failed"
            campaign.error_message = str(exc)
            campaign.completed_at = now_utc()
            for log in pending_logs:
                log.status = "failed"
                log.error_message = str(exc)
                campaign.failed_count += 1
            db.commit()
            return

        # Pre-load all contacts & companies in 2 bulk queries to eliminate N+1 DB lookups
        contact_ids = {l.contact_id for l in pending_logs if l.contact_id}
        company_ids = {l.company_id for l in pending_logs if l.company_id}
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
                    "subject_template": campaign.subject,
                    "body_html_template": campaign.body_html,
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

                if result["success"]:
                    log.status = "sent"
                    log.sent_at = result["sent_at"]
                    log.error_message = None
                    campaign.sent_count += 1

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
                                title=f"Bulk Outreach: {result['personalized_subject'][:180]}",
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
                    campaign.failed_count += 1

                completed_since_commit += 1
                if completed_since_commit >= DB_BATCH_COMMIT_SIZE:
                    db.commit()
                    completed_since_commit = 0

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
        for client in opened_smtp_clients:
            try:
                client.quit()
            except Exception:
                pass
        db.close()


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

    failed_logs = [
        l for l in campaign.logs if l.status == "failed" and l.recipient_email
    ]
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

    campaign.failed_count = max(0, campaign.failed_count - len(failed_logs))
    campaign.status = "queued"
    campaign.error_message = None
    campaign.completed_at = None
    db.commit()
    db.refresh(campaign)

    background_tasks.add_task(
        process_bulk_campaign_task,
        campaign.id,
        user_id,
        True,
    )
    return campaign
