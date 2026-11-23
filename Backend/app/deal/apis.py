import io
from datetime import date
from typing import Optional, List, Tuple
from sqlalchemy.orm import Session
from sqlalchemy import or_, func
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

from app.deal import models, schema
from app.company.models import Company
from app.contact.models import ContactPerson


def get_deal_by_id(
    db: Session, deal_id: int, user_id: int
) -> Optional[models.InquiryDeal]:
    """Retrieves an active deal by ID belonging to user."""
    return (
        db.query(models.InquiryDeal)
        .filter(
            models.InquiryDeal.id == deal_id,
            models.InquiryDeal.user_id == user_id,
            models.InquiryDeal.deleted_at.is_(None),
        )
        .first()
    )


def get_deals(
    db: Session,
    user_id: int,
    company_id: Optional[int] = None,
    contact_id: Optional[int] = None,
    status: Optional[str] = None,
    deal_type: Optional[str] = None,
    priority: Optional[str] = None,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    search: Optional[str] = None,
    skip: int = 0,
    limit: int = 100,
) -> Tuple[List[models.InquiryDeal], int]:
    """Retrieves deals with filters and search."""
    query = (
        db.query(models.InquiryDeal)
        .join(Company, models.InquiryDeal.company_id == Company.id)
        .outerjoin(ContactPerson, models.InquiryDeal.contact_person_id == ContactPerson.id)
        .filter(
            models.InquiryDeal.user_id == user_id,
            models.InquiryDeal.deleted_at.is_(None),
            Company.deleted_at.is_(None),
        )
    )

    if company_id:
        query = query.filter(models.InquiryDeal.company_id == company_id)

    if contact_id:
        query = query.filter(models.InquiryDeal.contact_person_id == contact_id)

    if status and status != "all":
        query = query.filter(models.InquiryDeal.status == status)

    if deal_type and deal_type != "all":
        query = query.filter(models.InquiryDeal.deal_type == deal_type)

    if priority and priority != "all":
        query = query.filter(models.InquiryDeal.priority == priority)

    if date_from:
        query = query.filter(models.InquiryDeal.date_received >= date_from)

    if date_to:
        query = query.filter(models.InquiryDeal.date_received <= date_to)

    if search:
        pattern = f"%{search.strip()}%"
        query = query.filter(
            or_(
                models.InquiryDeal.title.ilike(pattern),
                models.InquiryDeal.description.ilike(pattern),
                Company.name.ilike(pattern),
                ContactPerson.name.ilike(pattern),
            )
        )

    total = query.count()
    items = (
        query.order_by(models.InquiryDeal.date_received.desc(), models.InquiryDeal.id.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )
    return items, total


DEAL_EXPORT_COLUMNS = {
    "id": {"label": "Deal ID", "align": "center", "min_width": 12},
    "title": {"label": "Deal / Inquiry Title", "align": "left", "min_width": 28},
    "deal_type": {"label": "Type", "align": "center", "min_width": 16},
    "status": {"label": "Current Status", "align": "center", "min_width": 18},
    "priority": {"label": "Priority", "align": "center", "min_width": 12},
    "date_received": {"label": "Date Received", "align": "center", "min_width": 15},
    "company_name": {"label": "Associated Company", "align": "left", "min_width": 25},
    "contact_name": {"label": "Contact Person", "align": "left", "min_width": 20},
    "contact_designation": {"label": "Contact Designation", "align": "left", "min_width": 20},
    "contact_email": {"label": "Contact Email", "align": "left", "min_width": 25},
    "contact_phone": {"label": "Contact Phone", "align": "left", "min_width": 18},
    "current_follow_up_stage": {"label": "Follow-Up Stage", "align": "center", "min_width": 18},
    "next_follow_up_date": {"label": "Next Follow-Up Date", "align": "center", "min_width": 18},
    "closed_date": {"label": "Closed Date", "align": "center", "min_width": 15},
    "lost_reason": {"label": "Lost Reason", "align": "left", "min_width": 25},
    "description": {"label": "Description", "align": "left", "min_width": 35},
    "notes": {"label": "Internal Notes", "align": "left", "min_width": 35},
}


def _extract_deal_value(deal: models.InquiryDeal, col_key: str):
    if col_key == "id":
        return deal.id
    elif col_key == "title":
        return deal.title
    elif col_key == "deal_type":
        return deal.deal_type
    elif col_key == "status":
        return deal.status
    elif col_key == "priority":
        return deal.priority or "Medium"
    elif col_key == "date_received":
        return deal.date_received.isoformat() if deal.date_received else ""
    elif col_key == "company_name":
        return deal.company.name if deal.company else "Unknown"
    elif col_key == "contact_name":
        return deal.contact_person.name if deal.contact_person else ""
    elif col_key == "contact_designation":
        return deal.contact_person.designation if deal.contact_person else ""
    elif col_key == "contact_email":
        return deal.contact_person.email if deal.contact_person and deal.contact_person.email else ""
    elif col_key == "contact_phone":
        return deal.contact_person.phone if deal.contact_person and deal.contact_person.phone else ""
    elif col_key == "current_follow_up_stage":
        return deal.current_follow_up_stage or "None"
    elif col_key == "next_follow_up_date":
        return deal.next_follow_up_date.isoformat() if deal.next_follow_up_date else ""
    elif col_key == "closed_date":
        return deal.closed_date.isoformat() if deal.closed_date else ""
    elif col_key == "lost_reason":
        return deal.lost_reason or ""
    elif col_key == "description":
        return deal.description or ""
    elif col_key == "notes":
        return deal.notes or ""
    return ""


def generate_deals_excel(
    deals: List[models.InquiryDeal],
    selected_columns: Optional[List[str]] = None,
    group_by: Optional[str] = "none",
) -> io.BytesIO:
    """Generates an Excel workbook (.xlsx) containing deals data with optional custom columns and grouping."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Deals & Inquiries"

    # Validate and filter columns
    if not selected_columns:
        valid_cols = list(DEAL_EXPORT_COLUMNS.keys())
    else:
        valid_cols = [c.strip() for c in selected_columns if c.strip() in DEAL_EXPORT_COLUMNS]
        if not valid_cols:
            valid_cols = list(DEAL_EXPORT_COLUMNS.keys())

    # Define styling palette matching RelateFlow theme
    header_fill = PatternFill(start_color="088395", end_color="088395", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    group_fill = PatternFill(start_color="E0F2FE", end_color="E0F2FE", fill_type="solid")
    group_font = Font(name="Calibri", size=10, bold=True, color="0369A1")
    data_font = Font(name="Calibri", size=10)
    center_align = Alignment(horizontal="center", vertical="center")
    left_align = Alignment(horizontal="left", vertical="center")
    thin_border = Border(
        left=Side(style="thin", color="E2E8F0"),
        right=Side(style="thin", color="E2E8F0"),
        top=Side(style="thin", color="E2E8F0"),
        bottom=Side(style="thin", color="E2E8F0"),
    )

    headers = [DEAL_EXPORT_COLUMNS[col]["label"] for col in valid_cols]
    ws.append(headers)

    # Style Header Row
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = center_align
        cell.border = thin_border
    ws.row_dimensions[1].height = 28

    # Sorting for grouping if requested
    sorted_deals = list(deals)
    if group_by == "company":
        sorted_deals.sort(
            key=lambda d: (
                (d.company.name.lower() if d.company else "zzz"),
                (d.date_received or date.min),
            )
        )
    elif group_by == "status":
        sorted_deals.sort(
            key=lambda d: (
                (d.status or "zzz"),
                (d.date_received or date.min),
            )
        )

    current_row = 2
    current_group_key = None

    # Populate Data Rows with Group Headers if requested
    for deal in sorted_deals:
        group_val = None
        if group_by == "company":
            group_val = deal.company.name if deal.company else "Unknown Company"
        elif group_by == "status":
            group_val = f"Status: {deal.status}"

        # Insert Group Header Banner Row if new group
        if group_by in ("company", "status") and group_val != current_group_key:
            current_group_key = group_val
            ws.append([f"▶ {current_group_key}"] + [""] * (len(valid_cols) - 1))
            ws.merge_cells(start_row=current_row, start_column=1, end_row=current_row, end_column=len(valid_cols))
            
            for col_idx in range(1, len(valid_cols) + 1):
                c = ws.cell(row=current_row, column=col_idx)
                c.fill = group_fill
                c.font = group_font
                c.alignment = left_align
                c.border = thin_border
            ws.row_dimensions[current_row].height = 22
            current_row += 1

        row_data = [_extract_deal_value(deal, col_key) for col_key in valid_cols]
        ws.append(row_data)

        # Style data row
        is_even = current_row % 2 == 0
        row_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid") if is_even else None

        for col_idx, col_key in enumerate(valid_cols, start=1):
            cell = ws.cell(row=current_row, column=col_idx)
            cell.font = data_font
            cell.border = thin_border
            if row_fill:
                cell.fill = row_fill
            cell.alignment = center_align if DEAL_EXPORT_COLUMNS[col_key]["align"] == "center" else left_align

        ws.row_dimensions[current_row].height = 20
        current_row += 1

    # Freeze panes on header row
    ws.freeze_panes = "A2"

    # Auto-adjust column widths
    for col_idx, col_key in enumerate(valid_cols, start=1):
        col_letter = get_column_letter(col_idx)
        max_len = len(DEAL_EXPORT_COLUMNS[col_key]["label"])
        for row in range(2, current_row):
            val = str(ws.cell(row=row, column=col_idx).value or "")
            if len(val) > max_len and not val.startswith("▶ "):
                max_len = len(val)
        min_w = DEAL_EXPORT_COLUMNS[col_key]["min_width"]
        ws.column_dimensions[col_letter].width = min(max(max_len + 4, min_w), 45)

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    return output


def create_deal(
    db: Session, payload: schema.DealCreate, user_id: int
) -> models.InquiryDeal:
    """Creates a new deal/inquiry record and creates the initial follow-up task if date provided."""
    today = date.today()
    date_received = payload.date_received or today

    deal = models.InquiryDeal(
        user_id=user_id,
        company_id=payload.company_id,
        contact_person_id=payload.contact_person_id,
        title=payload.title.strip(),
        deal_type=payload.deal_type,
        description=payload.description,
        date_received=date_received,
        status=payload.status,
        priority=payload.priority,
        current_follow_up_stage=payload.current_follow_up_stage,
        next_follow_up_date=payload.next_follow_up_date,
        notes=payload.notes,
    )
    db.add(deal)
    db.commit()
    db.refresh(deal)

    # Automatically create the initial pending follow-up record if next_follow_up_date is set
    if payload.next_follow_up_date:
        try:
            from app.followup.models import FollowUpRecord
            new_follow_up = FollowUpRecord(
                user_id=user_id,
                inquiry_deal_id=deal.id,
                company_id=deal.company_id,
                contact_person_id=deal.contact_person_id,
                sequence=deal.current_follow_up_stage if deal.current_follow_up_stage != "None" else "First Follow-Up",
                status="Pending",
                scheduled_date=payload.next_follow_up_date,
                performed_by="Account Lead",
                channel="Phone Call",
                notes=f"Initial outreach for: {deal.title}",
            )
            db.add(new_follow_up)
            db.commit()
        except Exception:
            pass

    return deal


def update_deal(
    db: Session, deal: models.InquiryDeal, payload: schema.DealUpdate
) -> models.InquiryDeal:
    """Updates deal fields."""
    update_data = payload.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        if value is not None and isinstance(value, str):
            value = value.strip()
        setattr(deal, field, value)

    db.commit()
    db.refresh(deal)
    return deal


def update_deal_status(
    db: Session, deal: models.InquiryDeal, payload: schema.DealStatusUpdate
) -> models.InquiryDeal:
    """Updates deal status (e.g. marking Closed or Lost with reasons)."""
    deal.status = payload.status
    today = date.today()

    if payload.status == "Closed":
        deal.closed_date = payload.closed_date or today
        deal.lost_reason = None
    elif payload.status == "Lost":
        deal.lost_reason = payload.lost_reason or "Client did not proceed."
    else:
        deal.closed_date = None
        deal.lost_reason = None

    db.commit()
    db.refresh(deal)
    return deal


def delete_deal(db: Session, deal: models.InquiryDeal) -> None:
    """Soft-deletes a deal record."""
    deal.deleted_at = func.now()
    db.commit()
