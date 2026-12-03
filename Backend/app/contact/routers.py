from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.auth.apis import get_current_user
from app.auth.models import User
from app.company.apis import get_company_by_id
from app.contact import schema, apis, excel_io

router = APIRouter(prefix="/contacts", tags=["Contact Persons"])


@router.post(
    "",
    response_model=schema.ContactResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Add a new contact person to a client company",
)
def create_contact_endpoint(
    payload: schema.ContactCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not payload.company_id or payload.company_id <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A valid positive company_id is required.",
        )

    # Verify company exists and belongs to current user
    company = get_company_by_id(db, payload.company_id, current_user.id)
    if not company:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Company with ID {payload.company_id} does not exist for this account.",
        )

    contact = apis.create_contact(db, payload, current_user.id)
    resp = schema.ContactResponse.model_validate(contact)
    resp.company_name = company.name
    return resp


@router.get(
    "",
    response_model=schema.ContactListResponse,
    summary="List contact persons with optional company filter and search",
)
def list_contacts_endpoint(
    company_id: Optional[int] = Query(None, description="Filter contacts by company ID"),
    search: Optional[str] = Query(
        None, description="Search term for name, designation, email, phone, or company name"
    ),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items, total = apis.get_contacts(
        db,
        user_id=current_user.id,
        company_id=company_id,
        search=search,
        skip=skip,
        limit=limit,
    )

    result = []
    for c in items:
        resp = schema.ContactResponse.model_validate(c)
        resp.company_name = c.company.name if c.company else None
        result.append(resp)

    return schema.ContactListResponse(total=total, items=result)


@router.get(
    "/export/template",
    summary="Download formatted .xlsx template for bulk contact & company import",
)
def download_contact_import_template_endpoint(
    current_user: User = Depends(get_current_user),
):
    buf = excel_io.generate_contact_import_template()
    headers = {
        "Content-Disposition": 'attachment; filename="contacts_import_template.xlsx"',
        "Access-Control-Expose-Headers": "Content-Disposition",
    }
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers=headers,
    )


@router.get(
    "/export/excel",
    summary="Export contacts directory to an import-compatible .xlsx spreadsheet",
)
def export_contacts_excel_endpoint(
    company_id: Optional[int] = Query(None, description="Filter contacts by company ID"),
    search: Optional[str] = Query(None, description="Search term"),
    has_email: Optional[str] = Query(
        "all", description="Filter by email presence: 'all', 'has_email', or 'missing_email'"
    ),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items, _ = apis.get_contacts(
        db,
        user_id=current_user.id,
        company_id=company_id,
        search=search,
        skip=0,
        limit=10000,
    )

    if has_email == "has_email":
        items = [c for c in items if c.email and c.email.strip()]
    elif has_email == "missing_email":
        items = [c for c in items if not (c.email and c.email.strip())]

    buf = excel_io.generate_contacts_excel(items)
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    headers = {
        "Content-Disposition": f'attachment; filename="contacts_export_{timestamp}.xlsx"',
        "Access-Control-Expose-Headers": "Content-Disposition",
    }
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers=headers,
    )


@router.post(
    "/import/preview",
    response_model=schema.ContactImportPreviewResponse,
    summary="Parse and validate uploaded .xlsx file before committing contacts",
)
async def preview_contact_import_endpoint(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not file.filename or not file.filename.lower().endswith(".xlsx"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please upload a valid .xlsx Excel workbook.",
        )

    file_bytes = await file.read()
    try:
        return excel_io.parse_and_preview_contacts_excel(db, current_user.id, file_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.post(
    "/import/confirm",
    response_model=schema.ContactImportCommitResponse,
    summary="Bulk create/update companies and contacts from validated preview rows",
)
def confirm_contact_import_endpoint(
    payload: schema.ContactImportCommitRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return excel_io.commit_bulk_contacts_import(db, current_user.id, payload)


@router.get(
    "/{contact_id}",
    response_model=schema.ContactResponse,
    summary="Get single contact person details",
)
def get_contact_endpoint(
    contact_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    contact = apis.get_contact_by_id(db, contact_id, current_user.id)
    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Contact person not found",
        )

    resp = schema.ContactResponse.model_validate(contact)
    resp.company_name = contact.company.name if contact.company else None
    return resp


@router.put(
    "/{contact_id}",
    response_model=schema.ContactResponse,
    summary="Update contact person details",
)
def update_contact_endpoint(
    contact_id: int,
    payload: schema.ContactUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    contact = apis.get_contact_by_id(db, contact_id, current_user.id)
    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Contact person not found",
        )

    if payload.company_id and payload.company_id != contact.company_id:
        company = get_company_by_id(db, payload.company_id, current_user.id)
        if not company:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Target company not found",
            )

    updated = apis.update_contact(db, contact, payload)
    resp = schema.ContactResponse.model_validate(updated)
    resp.company_name = updated.company.name if updated.company else None
    return resp


@router.delete(
    "/{contact_id}",
    status_code=status.HTTP_200_OK,
    summary="Delete contact person (soft delete)",
)
def delete_contact_endpoint(
    contact_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    contact = apis.get_contact_by_id(db, contact_id, current_user.id)
    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Contact person not found",
        )

    apis.delete_contact(db, contact)
    return {"message": "Contact deleted successfully"}
