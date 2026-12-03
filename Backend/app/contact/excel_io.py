import io
import re
from datetime import date
from typing import Dict, List, Optional, Tuple
import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from sqlalchemy.orm import Session

from app.company.models import Company
from app.contact.models import ContactPerson
from app.contact.apis import _demote_other_primaries
from app.contact import schema


EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
VALID_RELATIONSHIP_STATUSES = {"prospect", "active", "previous"}

IMPORT_COLUMNS = [
    ("company_name", "Company Name *", 28),
    ("contact_name", "Contact Name *", 24),
    ("designation", "Designation / Title", 22),
    ("email", "Email Address", 28),
    ("phone", "Phone Number", 18),
    ("is_primary", "Is Primary (Yes/No)", 18),
    ("company_industry", "Company Industry", 24),
    ("company_location", "Company Location", 22),
    ("company_website", "Company Website", 24),
    ("relationship_status", "Relationship Status", 20),
    ("notes", "Notes", 32),
]

HEADER_ALIASES: Dict[str, str] = {
    "company name": "company_name",
    "company": "company_name",
    "builder name": "company_name",
    "organization": "company_name",
    "contact name": "contact_name",
    "full name": "contact_name",
    "name": "contact_name",
    "person name": "contact_name",
    "designation": "designation",
    "designation / title": "designation",
    "title": "designation",
    "role": "designation",
    "email": "email",
    "email address": "email",
    "mail": "email",
    "phone": "phone",
    "phone number": "phone",
    "mobile": "phone",
    "is primary": "is_primary",
    "is primary (yes/no)": "is_primary",
    "primary": "is_primary",
    "company industry": "company_industry",
    "industry": "company_industry",
    "company location": "company_location",
    "location": "company_location",
    "city": "company_location",
    "company website": "company_website",
    "website": "company_website",
    "relationship status": "relationship_status",
    "status": "relationship_status",
    "notes": "notes",
    "note": "notes",
}


def _clean_str(val) -> str:
    if val is None:
        return ""
    return str(val).strip()


def _parse_bool(val) -> bool:
    s = _clean_str(val).lower()
    return s in {"yes", "y", "true", "1"}


def _style_worksheet_headers(ws, titles: List[str], widths: List[int]) -> None:
    header_fill = PatternFill(start_color="088395", end_color="088395", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    center_align = Alignment(horizontal="center", vertical="center")
    thin_border = Border(
        left=Side(style="thin", color="E2E8F0"),
        right=Side(style="thin", color="E2E8F0"),
        top=Side(style="thin", color="E2E8F0"),
        bottom=Side(style="thin", color="E2E8F0"),
    )

    ws.append(titles)
    ws.row_dimensions[1].height = 28
    ws.freeze_panes = "A2"

    for col_idx, width in enumerate(widths, start=1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = center_align
        cell.border = thin_border
        ws.column_dimensions[get_column_letter(col_idx)].width = width


def generate_contact_import_template() -> io.BytesIO:
    """Generates a formatted .xlsx template with example row and instructions sheet."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Contacts Import"

    titles = [label for _, label, _ in IMPORT_COLUMNS]
    widths = [width for _, _, width in IMPORT_COLUMNS]
    _style_worksheet_headers(ws, titles, widths)

    example_row = [
        "Skyline Infrastructure & Builders",
        "Rajesh Sharma",
        "VP of Procurement",
        "rajesh.sharma@skylinedev.com",
        "+91-9876543210",
        "Yes",
        "Real Estate & Builders",
        "Ahmedabad, India",
        "www.skylinedev.com",
        "prospect",
        "Key decision maker for high-rise site contracts",
    ]
    ws.append(example_row)

    example_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    example_font = Font(name="Calibri", size=10, italic=True, color="475569")
    for col_idx in range(1, len(IMPORT_COLUMNS) + 1):
        c = ws.cell(row=2, column=col_idx)
        c.fill = example_fill
        c.font = example_font
        c.alignment = Alignment(horizontal="left", vertical="center")

    # Sheet 2: Instructions & Rules
    info_ws = wb.create_sheet(title="Instructions")
    _style_worksheet_headers(
        info_ws,
        ["Column", "Required?", "Accepted Values / Notes"],
        [26, 14, 72],
    )
    rules = [
        ("Company Name *", "Yes", "If the company already exists in your CRM, contacts link to it automatically (case-insensitive). Otherwise, a new company is created automatically."),
        ("Contact Name *", "Yes", "Full name of the contact person."),
        ("Designation / Title", "No", "Job title or role. Defaults to 'Contact Person' if left empty."),
        ("Email Address", "No", "Optional, but must be a valid email format if provided."),
        ("Phone Number", "No", "Direct mobile or office phone number."),
        ("Is Primary (Yes/No)", "No", "Use 'Yes' or 'No' (defaults to 'No')."),
        ("Company Industry", "No", "Used when creating a new company (defaults to 'General Enterprise')."),
        ("Company Location", "No", "Used when creating a new company (defaults to 'Global / Remote')."),
        ("Company Website", "No", "Optional website URL for newly created companies."),
        ("Relationship Status", "No", "Allowed values: prospect, active, previous (defaults to 'prospect')."),
        ("Notes", "No", "Optional relationship or background notes for this contact."),
    ]
    for r in rules:
        info_ws.append(list(r))

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


def generate_contacts_excel(contacts: List[ContactPerson]) -> io.BytesIO:
    """Exports existing contacts in the standardized import-compatible .xlsx layout."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Contacts Export"

    titles = [label for _, label, _ in IMPORT_COLUMNS]
    widths = [width for _, _, width in IMPORT_COLUMNS]
    _style_worksheet_headers(ws, titles, widths)

    even_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    data_font = Font(name="Calibri", size=10)
    thin_border = Border(
        left=Side(style="thin", color="E2E8F0"),
        right=Side(style="thin", color="E2E8F0"),
        top=Side(style="thin", color="E2E8F0"),
        bottom=Side(style="thin", color="E2E8F0"),
    )

    for row_idx, contact in enumerate(contacts, start=2):
        comp = contact.company
        row_values = [
            comp.name if comp else "",
            contact.name or "",
            contact.designation or "",
            contact.email or "",
            contact.phone or "",
            "Yes" if contact.is_primary else "No",
            comp.industry if comp else "",
            comp.location if comp else "",
            comp.website if comp and comp.website else "",
            comp.relationship_status if comp else "prospect",
            contact.notes or "",
        ]
        ws.append(row_values)
        for col_idx in range(1, len(row_values) + 1):
            c = ws.cell(row=row_idx, column=col_idx)
            c.font = data_font
            c.border = thin_border
            c.alignment = Alignment(horizontal="left", vertical="center")
            if row_idx % 2 == 0:
                c.fill = even_fill

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


def _map_excel_headers(header_row: Tuple) -> Dict[int, str]:
    col_map: Dict[int, str] = {}
    for idx, raw_val in enumerate(header_row):
        cleaned = _clean_str(raw_val).replace("*", "").strip().lower()
        if cleaned in HEADER_ALIASES:
            col_map[idx] = HEADER_ALIASES[cleaned]
    return col_map


def parse_and_preview_contacts_excel(
    db: Session, user_id: int, file_bytes: bytes
) -> schema.ContactImportPreviewResponse:
    """Parses uploaded .xlsx workbook, validates rows, matches companies, and flags duplicates."""
    try:
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
    except Exception as exc:
        raise ValueError(f"Unable to read Excel file (.xlsx required): {str(exc)}")

    ws = wb.active
    rows_iter = list(ws.iter_rows(values_only=True))
    if not rows_iter:
        raise ValueError("The uploaded Excel sheet is empty.")

    col_map = _map_excel_headers(rows_iter[0])
    if "company_name" not in col_map.values() or "contact_name" not in col_map.values():
        raise ValueError(
            "Missing required headers 'Company Name *' and 'Contact Name *'. "
            "Please download and use the standard Excel format."
        )

    existing_companies = (
        db.query(Company)
        .filter(Company.user_id == user_id, Company.deleted_at.is_(None))
        .all()
    )
    company_by_lower_name = {c.name.strip().lower(): c for c in existing_companies}

    existing_contacts = (
        db.query(ContactPerson)
        .filter(ContactPerson.user_id == user_id, ContactPerson.deleted_at.is_(None))
        .all()
    )
    existing_email_map: Dict[str, ContactPerson] = {}
    existing_comp_name_map: Dict[Tuple[int, str], ContactPerson] = {}
    for ec in existing_contacts:
        if ec.email and ec.email.strip():
            existing_email_map[ec.email.strip().lower()] = ec
        existing_comp_name_map[(ec.company_id, ec.name.strip().lower())] = ec

    seen_companies_in_file: set[str] = set()
    seen_emails_in_file: set[str] = set()
    seen_pairs_in_file: set[Tuple[str, str]] = set()

    preview_rows: List[schema.ContactImportRowSchema] = []
    valid_new_count = 0
    duplicate_count = 0
    error_count = 0
    new_company_names: set[str] = set()

    for excel_row_num, raw_row in enumerate(rows_iter[1:], start=2):
        # Skip completely empty rows
        if not any(_clean_str(cell) for cell in raw_row):
            continue

        row_dict: Dict[str, str] = {}
        is_primary_val = False
        for col_idx, field_key in col_map.items():
            cell_val = raw_row[col_idx] if col_idx < len(raw_row) else None
            if field_key == "is_primary":
                is_primary_val = _parse_bool(cell_val)
            else:
                row_dict[field_key] = _clean_str(cell_val)

        company_name = row_dict.get("company_name", "")
        contact_name = row_dict.get("contact_name", "")
        designation = row_dict.get("designation", "") or "Contact Person"
        email = row_dict.get("email", "")
        phone = row_dict.get("phone", "")
        company_industry = row_dict.get("company_industry", "") or "General Enterprise"
        company_location = row_dict.get("company_location", "") or "Global / Remote"
        company_website = row_dict.get("company_website", "")
        rel_status = (row_dict.get("relationship_status", "") or "prospect").lower()
        notes = row_dict.get("notes", "")

        errors: List[str] = []
        if not company_name:
            errors.append("Company Name is required")
        if not contact_name:
            errors.append("Contact Name is required")
        if email and not EMAIL_REGEX.match(email):
            errors.append(f"Invalid email format: {email}")
        if rel_status not in VALID_RELATIONSHIP_STATUSES:
            errors.append(
                f"Invalid relationship status '{rel_status}' (use prospect, active, or previous)"
            )
            rel_status = "prospect"

        comp_lower = company_name.lower()
        matched_company = company_by_lower_name.get(comp_lower) if company_name else None
        if matched_company:
            company_action = "existing"
        elif company_name:
            company_action = "create_new"
            if comp_lower not in seen_companies_in_file:
                new_company_names.add(comp_lower)
                seen_companies_in_file.add(comp_lower)
        else:
            company_action = "error"

        matched_contact_id: Optional[int] = None
        if errors:
            status_val = "error"
            status_reason = "; ".join(errors)
            error_count += 1
        else:
            dup_reason: Optional[str] = None
            email_lower = email.lower()
            pair_key = (comp_lower, contact_name.lower())

            if email_lower and email_lower in existing_email_map:
                matched = existing_email_map[email_lower]
                matched_contact_id = matched.id
                dup_reason = f"Email '{email}' already exists in CRM"
            elif matched_company and (matched_company.id, contact_name.lower()) in existing_comp_name_map:
                matched = existing_comp_name_map[(matched_company.id, contact_name.lower())]
                matched_contact_id = matched.id
                dup_reason = f"'{contact_name}' already exists under {matched_company.name}"
            elif email_lower and email_lower in seen_emails_in_file:
                dup_reason = f"Duplicate email '{email}' earlier in this file"
            elif pair_key in seen_pairs_in_file:
                dup_reason = f"Duplicate contact '{contact_name}' under '{company_name}' in this file"

            if email_lower:
                seen_emails_in_file.add(email_lower)
            seen_pairs_in_file.add(pair_key)

            if dup_reason:
                status_val = "duplicate"
                status_reason = dup_reason
                duplicate_count += 1
            else:
                status_val = "valid"
                status_reason = (
                    "Will create new company & contact"
                    if company_action == "create_new"
                    else "Will add contact to existing company"
                )
                valid_new_count += 1

        preview_rows.append(
            schema.ContactImportRowSchema(
                row_number=excel_row_num,
                company_name=company_name,
                contact_name=contact_name,
                designation=designation,
                email=email or None,
                phone=phone or None,
                is_primary=is_primary_val,
                company_industry=company_industry,
                company_location=company_location,
                company_website=company_website or None,
                relationship_status=rel_status,
                notes=notes or None,
                company_action=company_action,
                status=status_val,
                status_reason=status_reason,
                matched_contact_id=matched_contact_id,
            )
        )

    return schema.ContactImportPreviewResponse(
        total_rows=len(preview_rows),
        valid_new_count=valid_new_count,
        duplicate_count=duplicate_count,
        error_count=error_count,
        new_companies_count=len(new_company_names),
        rows=preview_rows,
    )


def commit_bulk_contacts_import(
    db: Session,
    user_id: int,
    payload: schema.ContactImportCommitRequest,
) -> schema.ContactImportCommitResponse:
    """Commits validated import rows into companies & contacts tables."""
    existing_companies = (
        db.query(Company)
        .filter(Company.user_id == user_id, Company.deleted_at.is_(None))
        .all()
    )
    company_cache: Dict[str, Company] = {c.name.strip().lower(): c for c in existing_companies}

    companies_created = 0
    contacts_created = 0
    contacts_updated = 0
    contacts_skipped = 0
    errors_skipped = 0
    today = date.today()

    for row in payload.rows:
        if row.status == "error" or not row.company_name.strip() or not row.contact_name.strip():
            errors_skipped += 1
            continue

        if row.status == "duplicate" and payload.duplicate_mode == "skip":
            contacts_skipped += 1
            continue

        comp_key = row.company_name.strip().lower()
        company = company_cache.get(comp_key)
        if not company:
            company = Company(
                user_id=user_id,
                name=row.company_name.strip(),
                industry=row.company_industry.strip() if row.company_industry else "General Enterprise",
                relationship_status=row.relationship_status or "prospect",
                location=row.company_location.strip() if row.company_location else "Global / Remote",
                website=row.company_website.strip() if row.company_website else None,
                first_engaged_date=today,
                last_interaction_date=today,
            )
            db.add(company)
            db.flush()
            company_cache[comp_key] = company
            companies_created += 1

        if row.status == "duplicate" and payload.duplicate_mode == "update" and row.matched_contact_id:
            existing_contact = (
                db.query(ContactPerson)
                .filter(
                    ContactPerson.id == row.matched_contact_id,
                    ContactPerson.user_id == user_id,
                    ContactPerson.deleted_at.is_(None),
                )
                .first()
            )
            if existing_contact:
                if row.is_primary and not existing_contact.is_primary:
                    _demote_other_primaries(db, existing_contact.company_id)
                existing_contact.designation = row.designation.strip() or existing_contact.designation
                if row.email:
                    existing_contact.email = row.email.strip()
                if row.phone:
                    existing_contact.phone = row.phone.strip()
                if row.notes:
                    existing_contact.notes = row.notes
                existing_contact.is_primary = row.is_primary or existing_contact.is_primary
                contacts_updated += 1
                continue
            else:
                contacts_skipped += 1
                continue

        # Either valid new row or duplicate_mode == 'create_anyway'
        if row.is_primary:
            _demote_other_primaries(db, company.id)

        new_contact = ContactPerson(
            user_id=user_id,
            company_id=company.id,
            name=row.contact_name.strip(),
            designation=(row.designation or "Contact Person").strip(),
            email=row.email.strip() if row.email else None,
            phone=row.phone.strip() if row.phone else None,
            is_primary=row.is_primary,
            notes=row.notes.strip() if row.notes else None,
            last_contacted_date=today,
        )
        db.add(new_contact)
        contacts_created += 1

    db.commit()
    return schema.ContactImportCommitResponse(
        companies_created=companies_created,
        contacts_created=contacts_created,
        contacts_updated=contacts_updated,
        contacts_skipped=contacts_skipped,
        errors_skipped=errors_skipped,
    )
