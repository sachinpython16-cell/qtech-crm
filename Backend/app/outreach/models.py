from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, func
from sqlalchemy.orm import relationship
from app.database import Base


class OutreachCampaign(Base):
    """Represents a bulk personalized outreach dispatch job."""

    __tablename__ = "outreach_campaigns"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    template_id = Column(
        Integer, ForeignKey("email_templates.id", ondelete="SET NULL"), nullable=True
    )

    subject = Column(String(500), nullable=False)
    body_html = Column(Text, nullable=False)
    status = Column(
        String(30), default="queued", nullable=False, index=True
    )  # 'queued', 'processing', 'completed', 'failed'

    total_recipients = Column(Integer, default=0, nullable=False)
    sent_count = Column(Integer, default=0, nullable=False)
    failed_count = Column(Integer, default=0, nullable=False)
    skipped_count = Column(Integer, default=0, nullable=False)
    opened_count = Column(Integer, default=0, server_default="0", nullable=False)
    error_message = Column(Text, nullable=True)

    # A -> B Read Follow-up Sequence Settings
    followup_mode = Column(
        String(20), default="none", server_default="none", nullable=False
    )  # 'none', 'manual', 'auto_on_read'
    followup_template_id = Column(
        Integer, ForeignKey("email_templates.id", ondelete="SET NULL"), nullable=True
    )
    followup_subject = Column(String(500), nullable=True)
    followup_body_html = Column(Text, nullable=True)
    followup_delay_minutes = Column(Integer, default=0, server_default="0", nullable=False)
    followup_sent_count = Column(Integer, default=0, server_default="0", nullable=False)
    parent_campaign_id = Column(
        Integer, ForeignKey("outreach_campaigns.id", ondelete="SET NULL"), nullable=True
    )

    created_at = Column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    completed_at = Column(DateTime(timezone=True), nullable=True)

    # Relationships
    logs = relationship(
        "OutreachRecipientLog",
        back_populates="campaign",
        cascade="all, delete-orphan",
        order_by="OutreachRecipientLog.id.asc()",
    )


class OutreachRecipientLog(Base):
    """Tracks per-contact delivery status, read events, and Template B follow-up state."""

    __tablename__ = "outreach_recipient_logs"

    id = Column(Integer, primary_key=True, index=True)
    campaign_id = Column(
        Integer,
        ForeignKey("outreach_campaigns.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    contact_id = Column(
        Integer, ForeignKey("contacts.id", ondelete="SET NULL"), nullable=True, index=True
    )
    company_id = Column(
        Integer, ForeignKey("companies.id", ondelete="SET NULL"), nullable=True, index=True
    )

    contact_name = Column(String(255), nullable=False)
    company_name = Column(String(255), nullable=False, default="Unknown")
    recipient_email = Column(String(255), nullable=True)

    step_number = Column(Integer, default=1, server_default="1", nullable=False)  # 1 = Template A, 2 = Template B
    tracking_token = Column(String(64), unique=True, index=True, nullable=True)

    status = Column(
        String(30), default="pending", nullable=False, index=True
    )  # 'pending', 'sent', 'failed', 'skipped_no_email'
    error_message = Column(Text, nullable=True)
    sent_at = Column(DateTime(timezone=True), nullable=True)

    # Read / Engagement Tracking
    opened_at = Column(DateTime(timezone=True), nullable=True)
    last_opened_at = Column(DateTime(timezone=True), nullable=True)
    open_count = Column(Integer, default=0, server_default="0", nullable=False)
    click_count = Column(Integer, default=0, server_default="0", nullable=False)

    # Step B Follow-up Tracking on Step 1 Logs
    followup_status = Column(
        String(30), default="none", server_default="none", nullable=False, index=True
    )  # 'none', 'waiting_read', 'scheduled', 'queued', 'sent', 'failed', 'skipped'
    followup_due_at = Column(DateTime(timezone=True), nullable=True, index=True)
    followup_sent_at = Column(DateTime(timezone=True), nullable=True)
    parent_log_id = Column(
        Integer,
        ForeignKey("outreach_recipient_logs.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # Relationships
    campaign = relationship("OutreachCampaign", back_populates="logs")
