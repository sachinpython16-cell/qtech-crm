from datetime import datetime
from typing import List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


FollowUpMode = Literal["none", "manual", "auto_on_read"]


class BulkSendRequest(BaseModel):
    contact_ids: List[int] = Field(..., min_length=1, description="Selected CRM contact person IDs")
    subject: str = Field(..., min_length=1, max_length=500)
    body_html: str = Field(..., min_length=1)
    template_id: Optional[int] = None
    log_interactions: bool = Field(
        default=True,
        description="Automatically record sent emails in CRM InteractionLog and update contact last_contacted_date.",
    )
    # A -> B Read Follow-up Options
    followup_mode: FollowUpMode = Field(
        default="none",
        description="none (single step), manual (send Template B to readers from tracker), or auto_on_read.",
    )
    followup_template_id: Optional[int] = None
    followup_subject: Optional[str] = Field(default=None, max_length=500)
    followup_body_html: Optional[str] = None
    followup_delay_minutes: int = Field(default=0, ge=0, le=43200)
    tracking_base_url: Optional[str] = Field(default=None, max_length=500)


class ManualFollowUpRequest(BaseModel):
    contact_ids: Optional[List[int]] = Field(
        default=None,
        description="Optional subset of contact IDs to follow up; defaults to all opened contacts not yet sent Template B.",
    )
    followup_template_id: Optional[int] = None
    followup_subject: Optional[str] = Field(default=None, min_length=1, max_length=500)
    followup_body_html: Optional[str] = Field(default=None, min_length=1)
    log_interactions: bool = True
    tracking_base_url: Optional[str] = Field(default=None, max_length=500)


class OutreachRecipientLogResponse(BaseModel):
    id: int
    campaign_id: int
    contact_id: Optional[int] = None
    company_id: Optional[int] = None
    contact_name: str
    company_name: str
    recipient_email: Optional[str] = None
    step_number: int = 1
    tracking_token: Optional[str] = None
    status: str
    error_message: Optional[str] = None
    sent_at: Optional[datetime] = None
    opened_at: Optional[datetime] = None
    last_opened_at: Optional[datetime] = None
    open_count: int = 0
    click_count: int = 0
    followup_status: str = "none"
    followup_due_at: Optional[datetime] = None
    followup_sent_at: Optional[datetime] = None
    parent_log_id: Optional[int] = None

    model_config = ConfigDict(from_attributes=True)


class OutreachCampaignResponse(BaseModel):
    id: int
    user_id: int
    template_id: Optional[int] = None
    subject: str
    body_html: str
    status: str
    total_recipients: int
    sent_count: int
    failed_count: int
    skipped_count: int
    opened_count: int = 0
    followup_mode: str = "none"
    followup_template_id: Optional[int] = None
    followup_subject: Optional[str] = None
    followup_body_html: Optional[str] = None
    followup_delay_minutes: int = 0
    followup_sent_count: int = 0
    parent_campaign_id: Optional[int] = None
    error_message: Optional[str] = None
    created_at: datetime
    completed_at: Optional[datetime] = None
    progress_percent: int = 0
    logs: List[OutreachRecipientLogResponse] = []

    model_config = ConfigDict(from_attributes=True)


class OutreachCampaignSummaryResponse(BaseModel):
    id: int
    user_id: int
    template_id: Optional[int] = None
    subject: str
    status: str
    total_recipients: int
    sent_count: int
    failed_count: int
    skipped_count: int
    opened_count: int = 0
    followup_mode: str = "none"
    followup_template_id: Optional[int] = None
    followup_subject: Optional[str] = None
    followup_delay_minutes: int = 0
    followup_sent_count: int = 0
    parent_campaign_id: Optional[int] = None
    progress_percent: int = 0
    error_message: Optional[str] = None
    created_at: datetime
    completed_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class OutreachCampaignListResponse(BaseModel):
    total: int
    items: List[OutreachCampaignSummaryResponse]


class QuotaStatusResponse(BaseModel):
    daily_limit: int
    sent_today: int
    remaining_today: int


class TrackingStatusResponse(BaseModel):
    tracking_enabled: bool
    public_base_url: str = ""
