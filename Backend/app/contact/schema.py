from datetime import date, datetime
from typing import Literal, Optional, List
from pydantic import BaseModel, ConfigDict, Field, field_validator


class ContactBase(BaseModel):
    company_id: int
    name: str = Field(..., min_length=1, max_length=255)
    designation: str = Field(default="Contact Person", max_length=150)
    email: Optional[str] = Field(default=None, max_length=255)
    phone: Optional[str] = Field(default=None, max_length=50)
    is_primary: bool = False
    notes: Optional[str] = None
    last_contacted_date: Optional[date] = None

    @field_validator("email", mode="before")
    @classmethod
    def clean_email(cls, v):
        if not v or (isinstance(v, str) and not v.strip()):
            return None
        return v.strip()


class ContactCreate(ContactBase):
    pass


class ContactUpdate(BaseModel):
    company_id: Optional[int] = None
    name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    designation: Optional[str] = Field(default=None, max_length=150)
    email: Optional[str] = Field(default=None, max_length=255)
    phone: Optional[str] = Field(default=None, max_length=50)
    is_primary: Optional[bool] = None
    notes: Optional[str] = None
    last_contacted_date: Optional[date] = None

    @field_validator("email", mode="before")
    @classmethod
    def clean_email(cls, v):
        if not v or (isinstance(v, str) and not v.strip()):
            return None
        return v.strip()


class ContactResponse(ContactBase):
    id: int
    user_id: int
    company_name: Optional[str] = None
    created_at: datetime
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class ContactListResponse(BaseModel):
    total: int
    items: List[ContactResponse]


class ContactImportRowSchema(BaseModel):
    row_number: int
    company_name: str = ""
    contact_name: str = ""
    designation: str = "Contact Person"
    email: Optional[str] = None
    phone: Optional[str] = None
    is_primary: bool = False
    company_industry: str = "General Enterprise"
    company_location: str = "Global / Remote"
    company_website: Optional[str] = None
    relationship_status: str = "prospect"
    notes: Optional[str] = None
    company_action: Literal["existing", "create_new", "error"]
    status: Literal["valid", "duplicate", "error"]
    status_reason: str = ""
    matched_contact_id: Optional[int] = None


class ContactImportPreviewResponse(BaseModel):
    total_rows: int
    valid_new_count: int
    duplicate_count: int
    error_count: int
    new_companies_count: int
    rows: List[ContactImportRowSchema]


class ContactImportCommitRequest(BaseModel):
    duplicate_mode: Literal["skip", "update", "create_anyway"] = "skip"
    rows: List[ContactImportRowSchema]


class ContactImportCommitResponse(BaseModel):
    companies_created: int
    contacts_created: int
    contacts_updated: int
    contacts_skipped: int
    errors_skipped: int
