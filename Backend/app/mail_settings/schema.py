from datetime import datetime
from typing import List, Literal, Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field


MailAuthMode = Literal["smtp", "oauth"]
SMTPEncryption = Literal["tls", "ssl", "none"]
TemplateCategory = Literal["builders", "corporate", "followup", "vendors", "custom"]
TemplateRole = Literal["general", "template_a", "template_b"]
OAuthProvider = Literal["google", "microsoft"]


class SMTPConfigSchema(BaseModel):
    host: str = Field(default="smtp.gmail.com", max_length=255)
    port: int = Field(default=587, ge=1, le=65535)
    encryption: SMTPEncryption = "tls"
    username: str = Field(default="", max_length=255)
    password: Optional[str] = Field(
        default=None,
        description="Write-only on update; omitted or None keeps existing stored password.",
    )
    has_password: bool = False
    from_name: str = Field(default="RelateFlow CRM Outreach", max_length=255)
    from_email: str = Field(default="", max_length=255)
    reply_to: Optional[str] = Field(default=None, max_length=255)


class OAuthProviderStatusSchema(BaseModel):
    provider: OAuthProvider
    connected: bool = False
    connected_email: Optional[str] = None
    connected_at: Optional[datetime] = None


class OAuthConfigGroupSchema(BaseModel):
    google: OAuthProviderStatusSchema
    microsoft: OAuthProviderStatusSchema


class MailConfigurationResponse(BaseModel):
    id: int
    user_id: int
    auth_mode: MailAuthMode
    smtp: SMTPConfigSchema
    oauth: OAuthConfigGroupSchema
    daily_sending_limit: int
    include_unsubscribe_link: bool
    signature: Optional[str] = None
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class SMTPConfigUpdate(BaseModel):
    host: Optional[str] = Field(default=None, max_length=255)
    port: Optional[int] = Field(default=None, ge=1, le=65535)
    encryption: Optional[SMTPEncryption] = None
    username: Optional[str] = Field(default=None, max_length=255)
    password: Optional[str] = None
    clear_password: bool = False
    from_name: Optional[str] = Field(default=None, max_length=255)
    from_email: Optional[str] = Field(default=None, max_length=255)
    reply_to: Optional[str] = Field(default=None, max_length=255)


class MailConfigurationUpdate(BaseModel):
    auth_mode: Optional[MailAuthMode] = None
    smtp: Optional[SMTPConfigUpdate] = None
    daily_sending_limit: Optional[int] = Field(default=None, ge=1, le=5000)
    include_unsubscribe_link: Optional[bool] = None
    signature: Optional[str] = None


class TestMailRequest(BaseModel):
    recipient_email: EmailStr
    send_sample_email: bool = True


class TestMailResponse(BaseModel):
    success: bool
    message: str


class OAuthConnectRequest(BaseModel):
    email: Optional[EmailStr] = None
    refresh_token: Optional[str] = None


class OAuthAuthorizeResponse(BaseModel):
    configured: bool
    provider: OAuthProvider
    auth_url: Optional[str] = None
    redirect_uri: str
    message: str


class OAuthExchangeRequest(BaseModel):
    code: Optional[str] = None
    state: Optional[str] = None
    error: Optional[str] = None
    error_description: Optional[str] = None


class OAuthExchangeResponse(BaseModel):
    success: bool
    provider: Optional[str] = None
    email: Optional[str] = None
    message: str


class EmailTemplateBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    category: TemplateCategory = "custom"
    template_role: TemplateRole = "general"
    subject: str = Field(..., min_length=1, max_length=500)
    body: str = Field(..., min_length=1)
    is_default: bool = False


class EmailTemplateCreate(EmailTemplateBase):
    pass


class EmailTemplateUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    category: Optional[TemplateCategory] = None
    template_role: Optional[TemplateRole] = None
    subject: Optional[str] = Field(default=None, min_length=1, max_length=500)
    body: Optional[str] = Field(default=None, min_length=1)
    is_default: Optional[bool] = None


class EmailTemplateResponse(BaseModel):
    id: int
    user_id: int
    name: str
    category: str
    template_role: str = "general"
    subject: str
    body: str
    is_default: bool
    created_at: datetime
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class EmailTemplateListResponse(BaseModel):
    total: int
    items: List[EmailTemplateResponse]
