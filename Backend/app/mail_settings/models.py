from sqlalchemy import Column, Integer, String, Text, Boolean, DateTime, ForeignKey, func
from sqlalchemy.orm import relationship
from app.database import Base


class MailConfiguration(Base):
    """Stores per-user SMTP / OAuth 2.0 delivery configuration, sender identity, and quotas."""

    __tablename__ = "mail_configurations"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True, index=True
    )

    # Delivery Auth Mode: 'smtp' | 'oauth'
    auth_mode = Column(String(20), default="smtp", nullable=False)

    # Standard SMTP Configuration
    smtp_host = Column(String(255), default="smtp.gmail.com", nullable=False)
    smtp_port = Column(Integer, default=587, nullable=False)
    smtp_encryption = Column(String(20), default="tls", nullable=False)  # 'tls', 'ssl', 'none'
    smtp_username = Column(String(255), default="", nullable=False)
    smtp_password_encrypted = Column(Text, nullable=True)

    # Sender Identity
    from_name = Column(String(255), default="RelateFlow CRM Outreach", nullable=False)
    from_email = Column(String(255), default="", nullable=False)
    reply_to = Column(String(255), nullable=True)

    # OAuth 2.0 Providers Status & Encrypted Refresh Tokens
    google_connected = Column(Boolean, default=False, nullable=False)
    google_email = Column(String(255), nullable=True)
    google_connected_at = Column(DateTime(timezone=True), nullable=True)
    google_refresh_token_encrypted = Column(Text, nullable=True)

    microsoft_connected = Column(Boolean, default=False, nullable=False)
    microsoft_email = Column(String(255), nullable=True)
    microsoft_connected_at = Column(DateTime(timezone=True), nullable=True)
    microsoft_refresh_token_encrypted = Column(Text, nullable=True)

    # Deliverability, Throttling & Signature
    daily_sending_limit = Column(Integer, default=150, nullable=False)
    include_unsubscribe_link = Column(Boolean, default=True, nullable=False)
    signature = Column(Text, nullable=True)

    created_at = Column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=True,
    )


class EmailTemplate(Base):
    """Stores reusable HTML email templates segmented by client category."""

    __tablename__ = "email_templates"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )

    name = Column(String(255), nullable=False, index=True)
    category = Column(
        String(50), default="custom", nullable=False, index=True
    )  # 'builders', 'corporate', 'followup', 'vendors', 'custom'
    template_role = Column(
        String(20), default="general", server_default="general", nullable=False, index=True
    )  # 'general', 'template_a', 'template_b'
    subject = Column(String(500), nullable=False)
    body = Column(Text, nullable=False)
    is_default = Column(Boolean, default=False, nullable=False)

    created_at = Column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=True,
    )
    deleted_at = Column(DateTime(timezone=True), nullable=True)
