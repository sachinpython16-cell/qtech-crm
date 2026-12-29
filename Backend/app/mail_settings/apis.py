import smtplib
import ssl
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import List, Optional, Tuple
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import now_utc
from app.mail_settings import models, schema
from app.mail_settings.oauth import (
    get_active_oauth_sender,
    refresh_oauth_access_token,
    send_via_oauth_provider,
)
from app.mail_settings.security import encrypt_secret, decrypt_secret


def serialize_mail_config(
    config: models.MailConfiguration,
) -> schema.MailConfigurationResponse:
    """Converts MailConfiguration ORM model into API response with masked secrets."""
    return schema.MailConfigurationResponse(
        id=config.id,
        user_id=config.user_id,
        auth_mode=config.auth_mode,  # type: ignore[arg-type]
        smtp=schema.SMTPConfigSchema(
            host=config.smtp_host,
            port=config.smtp_port,
            encryption=config.smtp_encryption,  # type: ignore[arg-type]
            username=config.smtp_username,
            password=None,
            has_password=bool(config.smtp_password_encrypted),
            from_name=config.from_name,
            from_email=config.from_email,
            reply_to=config.reply_to,
        ),
        oauth=schema.OAuthConfigGroupSchema(
            google=schema.OAuthProviderStatusSchema(
                provider="google",
                connected=config.google_connected,
                connected_email=config.google_email,
                connected_at=config.google_connected_at,
            ),
            microsoft=schema.OAuthProviderStatusSchema(
                provider="microsoft",
                connected=config.microsoft_connected,
                connected_email=config.microsoft_email,
                connected_at=config.microsoft_connected_at,
            ),
        ),
        daily_sending_limit=config.daily_sending_limit,
        include_unsubscribe_link=config.include_unsubscribe_link,
        signature=config.signature,
        updated_at=config.updated_at,
    )


def get_or_create_mail_config(
    db: Session, user_id: int, default_email: str = ""
) -> models.MailConfiguration:
    """Fetches user's mail configuration or initializes default settings row."""
    config = (
        db.query(models.MailConfiguration)
        .filter(models.MailConfiguration.user_id == user_id)
        .first()
    )
    if not config:
        config = models.MailConfiguration(
            user_id=user_id,
            auth_mode="smtp",
            smtp_host="smtp.gmail.com",
            smtp_port=587,
            smtp_encryption="tls",
            smtp_username=default_email,
            from_name="RelateFlow CRM Outreach",
            from_email=default_email,
            reply_to=default_email or None,
            daily_sending_limit=150,
            include_unsubscribe_link=True,
            signature="--\nSent via RelateFlow B2B CRM Portal\nConfidential Business Communication",
        )
        db.add(config)
        db.commit()
        db.refresh(config)
    return config


def update_mail_config(
    db: Session, user_id: int, payload: schema.MailConfigurationUpdate
) -> models.MailConfiguration:
    """Updates mail delivery mode, SMTP credentials (encrypted), sender identity, and quotas."""
    config = get_or_create_mail_config(db, user_id)

    if payload.auth_mode is not None:
        config.auth_mode = payload.auth_mode

    if payload.smtp is not None:
        smtp_in = payload.smtp
        if smtp_in.host is not None:
            config.smtp_host = smtp_in.host.strip()
        if smtp_in.port is not None:
            config.smtp_port = smtp_in.port
        if smtp_in.encryption is not None:
            config.smtp_encryption = smtp_in.encryption
        if smtp_in.username is not None:
            config.smtp_username = smtp_in.username.strip()
        if smtp_in.clear_password:
            config.smtp_password_encrypted = None
        elif smtp_in.password:
            config.smtp_password_encrypted = encrypt_secret(smtp_in.password)
        if smtp_in.from_name is not None:
            config.from_name = smtp_in.from_name.strip()
        if smtp_in.from_email is not None:
            config.from_email = smtp_in.from_email.strip()
        if smtp_in.reply_to is not None:
            config.reply_to = smtp_in.reply_to.strip() or None

    if payload.daily_sending_limit is not None:
        config.daily_sending_limit = payload.daily_sending_limit
    if payload.include_unsubscribe_link is not None:
        config.include_unsubscribe_link = payload.include_unsubscribe_link
    if payload.signature is not None:
        config.signature = payload.signature

    db.commit()
    db.refresh(config)
    return config


def update_oauth_connection(
    db: Session,
    user_id: int,
    provider: schema.OAuthProvider,
    connected: bool,
    email: Optional[str] = None,
    refresh_token: Optional[str] = None,
) -> models.MailConfiguration:
    """Updates Google or Microsoft OAuth connection status and encrypted refresh token."""
    config = get_or_create_mail_config(db, user_id)
    now = now_utc()

    if provider == "google":
        config.google_connected = connected
        config.google_email = email if connected else None
        config.google_connected_at = now if connected else None
        config.google_refresh_token_encrypted = (
            encrypt_secret(refresh_token) if connected and refresh_token else None
        )
    else:
        config.microsoft_connected = connected
        config.microsoft_email = email if connected else None
        config.microsoft_connected_at = now if connected else None
        config.microsoft_refresh_token_encrypted = (
            encrypt_secret(refresh_token) if connected and refresh_token else None
        )

    db.commit()
    db.refresh(config)
    return config


def open_smtp_client(config: models.MailConfiguration, timeout: int = 15) -> smtplib.SMTP:
    """Opens and authenticates an SMTP client connection from stored configuration."""
    if not config.smtp_host or not config.smtp_username:
        raise ValueError("SMTP Host and Username are required before connecting.")

    password = decrypt_secret(config.smtp_password_encrypted)
    if not password:
        raise ValueError("SMTP Password / App Password is missing. Save your password first.")

    context = ssl.create_default_context()
    if config.smtp_encryption == "ssl":
        server: smtplib.SMTP = smtplib.SMTP_SSL(
            config.smtp_host, config.smtp_port, timeout=timeout, context=context
        )
    else:
        server = smtplib.SMTP(config.smtp_host, config.smtp_port, timeout=timeout)
        server.ehlo()
        if config.smtp_encryption == "tls":
            server.starttls(context=context)
            server.ehlo()

    server.login(config.smtp_username, password)
    return server


def test_mail_connection(
    db: Session, user_id: int, recipient_email: str, send_sample_email: bool = True
) -> schema.TestMailResponse:
    """Verifies SMTP/OAuth mail handshake and optionally dispatches a verification email."""
    config = get_or_create_mail_config(db, user_id)

    if config.auth_mode == "oauth":
        try:
            provider, sender_email, encrypted_rt = get_active_oauth_sender(config)
            access_token = refresh_oauth_access_token(provider, encrypted_rt)

            if send_sample_email:
                effective_from = config.from_email or sender_email
                msg = MIMEMultipart("alternative")
                msg["Subject"] = f"RelateFlow CRM — {provider.title()} OAuth Mail Verified"
                msg["From"] = f"{config.from_name} <{effective_from}>"
                msg["To"] = recipient_email
                if config.reply_to:
                    msg["Reply-To"] = config.reply_to

                html_body = (
                    "<div style='font-family: sans-serif; padding: 16px; color: #1e293b;'>"
                    f"<h3 style='color: #088395;'>{provider.title()} OAuth 2.0 Verified</h3>"
                    "<p>Your RelateFlow CRM OAuth mail integration succeeded.</p>"
                    f"<p><strong>Authorized Mailbox:</strong> {sender_email}</p>"
                    "</div>"
                )
                msg.attach(MIMEText(f"RelateFlow CRM {provider.title()} OAuth verified.", "plain"))
                msg.attach(MIMEText(html_body, "html"))

                send_via_oauth_provider(
                    provider=provider,
                    access_token=access_token,
                    mime_msg=msg,
                    recipient_email=recipient_email,
                    subject=msg["Subject"],
                    html_body=html_body,
                    reply_to=config.reply_to,
                )

            return schema.TestMailResponse(
                success=True,
                message=(
                    f"OAuth test email dispatched to {recipient_email} via "
                    f"{provider.title()} ({sender_email})!"
                ),
            )
        except Exception as exc:
            return schema.TestMailResponse(
                success=False,
                message=str(exc),
            )

    try:
        server = open_smtp_client(config)
        try:
            if send_sample_email:
                sender_email = config.from_email or config.smtp_username
                msg = MIMEMultipart("alternative")
                msg["Subject"] = "RelateFlow CRM — Mail Configuration Test Verified"
                msg["From"] = f"{config.from_name} <{sender_email}>"
                msg["To"] = recipient_email
                if config.reply_to:
                    msg["Reply-To"] = config.reply_to

                html_body = (
                    "<div style='font-family: sans-serif; padding: 16px; color: #1e293b;'>"
                    "<h3 style='color: #088395;'>SMTP Connection Verified</h3>"
                    "<p>Your RelateFlow CRM outbound mail server handshake succeeded.</p>"
                    f"<p><strong>Host:</strong> {config.smtp_host}:{config.smtp_port} ({config.smtp_encryption.upper()})</p>"
                    "</div>"
                )
                msg.attach(MIMEText("RelateFlow CRM SMTP Connection Verified.", "plain"))
                msg.attach(MIMEText(html_body, "html"))
                server.sendmail(sender_email, [recipient_email], msg.as_string())
        finally:
            server.quit()

        return schema.TestMailResponse(
            success=True,
            message=(
                f"Test email dispatched to {recipient_email}! "
                f"SMTP handshake with {config.smtp_host}:{config.smtp_port} succeeded."
            ),
        )
    except smtplib.SMTPAuthenticationError:
        return schema.TestMailResponse(
            success=False,
            message="SMTP authentication failed. Check username or use a 16-character App Password for Gmail/Office 365.",
        )
    except Exception as exc:
        return schema.TestMailResponse(
            success=False,
            message=f"SMTP connection error: {str(exc)}",
        )


# ==============================================================================
# Email Template CRUD Services
# ==============================================================================
def list_templates(
    db: Session,
    user_id: int,
    category: Optional[str] = None,
    search: Optional[str] = None,
) -> Tuple[List[models.EmailTemplate], int]:
    """Lists active manually created email templates for the current user."""
    query = (
        db.query(models.EmailTemplate)
        .filter(models.EmailTemplate.user_id == user_id)
        .filter(models.EmailTemplate.deleted_at.is_(None))
    )

    if category and category != "all":
        query = query.filter(models.EmailTemplate.category == category)

    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            models.EmailTemplate.name.ilike(term)
            | models.EmailTemplate.subject.ilike(term)
            | models.EmailTemplate.body.ilike(term)
        )

    total = query.count()
    items = (
        query.order_by(
            models.EmailTemplate.is_default.desc(),
            models.EmailTemplate.updated_at.desc(),
            models.EmailTemplate.id.desc(),
        ).all()
    )
    return items, total


def get_template_by_id(
    db: Session, template_id: int, user_id: int
) -> Optional[models.EmailTemplate]:
    return (
        db.query(models.EmailTemplate)
        .filter(models.EmailTemplate.id == template_id)
        .filter(models.EmailTemplate.user_id == user_id)
        .filter(models.EmailTemplate.deleted_at.is_(None))
        .first()
    )


def _unset_other_defaults(db: Session, user_id: int, exclude_id: Optional[int] = None) -> None:
    query = (
        db.query(models.EmailTemplate)
        .filter(models.EmailTemplate.user_id == user_id)
        .filter(models.EmailTemplate.deleted_at.is_(None))
        .filter(models.EmailTemplate.is_default == True)
    )
    if exclude_id is not None:
        query = query.filter(models.EmailTemplate.id != exclude_id)
    query.update({models.EmailTemplate.is_default: False}, synchronize_session=False)


def create_template(
    db: Session, user_id: int, payload: schema.EmailTemplateCreate
) -> models.EmailTemplate:
    if payload.is_default:
        _unset_other_defaults(db, user_id)

    tmpl = models.EmailTemplate(
        user_id=user_id,
        name=payload.name.strip(),
        category=payload.category,
        template_role=payload.template_role,
        subject=payload.subject.strip(),
        body=payload.body,
        is_default=payload.is_default,
    )
    db.add(tmpl)
    db.commit()
    db.refresh(tmpl)
    return tmpl


def update_template(
    db: Session,
    tmpl: models.EmailTemplate,
    payload: schema.EmailTemplateUpdate,
) -> models.EmailTemplate:
    update_data = payload.model_dump(exclude_unset=True)
    if update_data.get("is_default") is True:
        _unset_other_defaults(db, tmpl.user_id, exclude_id=tmpl.id)

    for key, val in update_data.items():
        if isinstance(val, str) and key in ("name", "subject"):
            val = val.strip()
        setattr(tmpl, key, val)

    db.commit()
    db.refresh(tmpl)
    return tmpl


def set_default_template(db: Session, tmpl: models.EmailTemplate) -> models.EmailTemplate:
    _unset_other_defaults(db, tmpl.user_id, exclude_id=tmpl.id)
    tmpl.is_default = True
    db.commit()
    db.refresh(tmpl)
    return tmpl


def duplicate_template(db: Session, tmpl: models.EmailTemplate) -> models.EmailTemplate:
    copy = models.EmailTemplate(
        user_id=tmpl.user_id,
        name=f"{tmpl.name} (Copy)",
        category=tmpl.category,
        template_role=getattr(tmpl, "template_role", "general") or "general",
        subject=tmpl.subject,
        body=tmpl.body,
        is_default=False,
    )
    db.add(copy)
    db.commit()
    db.refresh(copy)
    return copy


def delete_template(db: Session, tmpl: models.EmailTemplate) -> None:
    was_default = tmpl.is_default
    tmpl.is_default = False
    tmpl.deleted_at = now_utc()
    db.commit()

    if was_default:
        next_tmpl = (
            db.query(models.EmailTemplate)
            .filter(models.EmailTemplate.user_id == tmpl.user_id)
            .filter(models.EmailTemplate.deleted_at.is_(None))
            .order_by(models.EmailTemplate.id.asc())
            .first()
        )
        if next_tmpl:
            next_tmpl.is_default = True
            db.commit()
