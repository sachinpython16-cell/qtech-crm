import logging
import time
from datetime import timedelta
from typing import List, Optional, Tuple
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


def create_and_start_bulk_campaign(
    db: Session,
    user_id: int,
    payload: schema.BulkSendRequest,
    background_tasks: BackgroundTasks,
) -> models.OutreachCampaign:
    """Validates recipients & mail configuration, records campaign logs, and launches background dispatch."""
    config = get_or_create_mail_config(db, user_id)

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


def process_bulk_campaign_task(
    campaign_id: int,
    user_id: int,
    log_interactions: bool = True,
) -> None:
    """Background worker that dispatches personalized HTML emails via SMTP or OAuth APIs."""
    db = SessionLocal()
    server = None
    oauth_provider = None
    oauth_access_token = None
    try:
        campaign = (
            db.query(models.OutreachCampaign)
            .filter(models.OutreachCampaign.id == campaign_id)
            .first()
        )
        if not campaign:
            return

        config = get_or_create_mail_config(db, user_id)
        campaign.status = "processing"
        db.commit()

        try:
            if config.auth_mode == "oauth":
                oauth_provider, _, encrypted_rt = get_active_oauth_sender(config)
                oauth_access_token = refresh_oauth_access_token(oauth_provider, encrypted_rt)
            else:
                server = open_smtp_client(config, timeout=20)
        except Exception as exc:
            logger.error(f"Campaign #{campaign_id} mail auth failed: {exc}")
            campaign.status = "failed"
            campaign.error_message = str(exc)
            campaign.completed_at = now_utc()
            for log in campaign.logs:
                if log.status == "pending":
                    log.status = "failed"
                    log.error_message = str(exc)
                    campaign.failed_count += 1
            db.commit()
            return

        sender_address = get_sender_address(config)
        today_date = now_utc().date()

        pending_logs = [l for l in campaign.logs if l.status == "pending"]
        for idx, log in enumerate(pending_logs):
            contact = (
                db.query(ContactPerson).filter(ContactPerson.id == log.contact_id).first()
                if log.contact_id
                else None
            )
            company = (
                db.query(Company).filter(Company.id == log.company_id).first()
                if log.company_id
                else None
            )

            designation = contact.designation if contact else "Leader"
            industry = company.industry if company else "Enterprise"
            company_name = company.name if company else log.company_name

            personalized_subject = interpolate_variables(
                campaign.subject,
                contact_name=log.contact_name,
                company_name=company_name,
                designation=designation,
                industry=industry,
                email=log.recipient_email or "",
            )
            personalized_html = interpolate_variables(
                campaign.body_html,
                contact_name=log.contact_name,
                company_name=company_name,
                designation=designation,
                industry=industry,
                email=log.recipient_email or "",
            )

            try:
                mime_msg = build_personalized_mime_message(
                    config=config,
                    recipient_email=log.recipient_email or "",
                    recipient_name=log.contact_name,
                    subject=personalized_subject,
                    body_html=personalized_html,
                )
                if config.auth_mode == "oauth" and oauth_provider and oauth_access_token:
                    full_html, _ = build_full_html_and_plain(config, personalized_html)
                    send_via_oauth_provider(
                        provider=oauth_provider,
                        access_token=oauth_access_token,
                        mime_msg=mime_msg,
                        recipient_email=log.recipient_email or "",
                        subject=personalized_subject,
                        html_body=full_html,
                        reply_to=config.reply_to,
                    )
                else:
                    assert server is not None
                    server.sendmail(
                        sender_address or "",
                        [log.recipient_email or ""],
                        mime_msg.as_string(),
                    )
                log.status = "sent"
                log.sent_at = now_utc()
                campaign.sent_count += 1

                # Sync CRM history: update contact's last_contacted_date & add InteractionLog
                if contact:
                    contact.last_contacted_date = today_date
                if log_interactions and log.company_id:
                    db.add(
                        InteractionLog(
                            user_id=user_id,
                            company_id=log.company_id,
                            contact_person_id=log.contact_id,
                            date=today_date,
                            interaction_type="Email Thread",
                            title=f"Bulk Outreach: {personalized_subject[:180]}",
                            details=f"Sent personalized outreach email to {log.contact_name} ({log.recipient_email}).",
                            logged_by=config.from_name or "Outreach Mailer",
                        )
                    )
            except Exception as exc:
                logger.warning(f"Failed sending to {log.recipient_email}: {exc}")
                log.status = "failed"
                log.error_message = str(exc)
                campaign.failed_count += 1

            db.commit()

            # Light pacing delay between recipients to improve deliverability
            if idx < len(pending_logs) - 1:
                time.sleep(0.25)

        campaign.status = "completed"
        campaign.completed_at = now_utc()
        db.commit()
    except Exception as exc:
        logger.error(f"Unexpected error in campaign #{campaign_id}: {exc}", exc_info=True)
    finally:
        if server:
            try:
                server.quit()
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
