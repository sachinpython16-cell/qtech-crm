from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field


class BulkSendRequest(BaseModel):
    contact_ids: List[int] = Field(..., min_length=1, description="Selected CRM contact person IDs")
    subject: str = Field(..., min_length=1, max_length=500)
    body_html: str = Field(..., min_length=1)
    template_id: Optional[int] = None
    log_interactions: bool = Field(
        default=True,
        description="Automatically record sent emails in CRM InteractionLog and update contact last_contacted_date.",
    )


class OutreachRecipientLogResponse(BaseModel):
    id: int
    campaign_id: int
    contact_id: Optional[int] = None
    company_id: Optional[int] = None
    contact_name: str
    company_name: str
    recipient_email: Optional[str] = None
    status: str
    error_message: Optional[str] = None
    sent_at: Optional[datetime] = None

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
