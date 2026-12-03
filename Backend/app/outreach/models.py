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
    error_message = Column(Text, nullable=True)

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
    """Tracks per-contact delivery status for an outreach campaign."""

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

    status = Column(
        String(30), default="pending", nullable=False, index=True
    )  # 'pending', 'sent', 'failed', 'skipped_no_email'
    error_message = Column(Text, nullable=True)
    sent_at = Column(DateTime(timezone=True), nullable=True)

    # Relationships
    campaign = relationship("OutreachCampaign", back_populates="logs")
