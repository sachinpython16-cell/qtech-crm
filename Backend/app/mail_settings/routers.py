from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.auth.apis import get_current_user
from app.auth.models import User
from app.mail_settings import apis, oauth, schema

mail_settings_router = APIRouter(prefix="/mail-settings", tags=["Mail Settings"])
email_templates_router = APIRouter(prefix="/email-templates", tags=["Email Templates"])


# ==============================================================================
# Mail Configuration Endpoints (/api/v1/mail-settings)
# ==============================================================================
@mail_settings_router.get(
    "",
    response_model=schema.MailConfigurationResponse,
    summary="Get active user's SMTP / OAuth mail configuration",
)
def get_mail_settings_endpoint(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    config = apis.get_or_create_mail_config(
        db, current_user.id, default_email=current_user.email or ""
    )
    return apis.serialize_mail_config(config)


@mail_settings_router.put(
    "",
    response_model=schema.MailConfigurationResponse,
    summary="Update SMTP credentials, sender identity, signature, or daily quotas",
)
def update_mail_settings_endpoint(
    payload: schema.MailConfigurationUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    config = apis.update_mail_config(db, current_user.id, payload)
    return apis.serialize_mail_config(config)


@mail_settings_router.post(
    "/test",
    response_model=schema.TestMailResponse,
    summary="Test outbound SMTP handshake or OAuth configuration",
)
def test_mail_settings_endpoint(
    payload: schema.TestMailRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return apis.test_mail_connection(
        db,
        user_id=current_user.id,
        recipient_email=payload.recipient_email,
        send_sample_email=payload.send_sample_email,
    )


@mail_settings_router.get(
    "/oauth/{provider}/authorize",
    response_model=schema.OAuthAuthorizeResponse,
    summary="Generate Google or Microsoft OAuth 2.0 popup consent URL",
)
def authorize_oauth_provider_endpoint(
    provider: schema.OAuthProvider,
    request: Request,
    origin: Optional[str] = Query(None, description="Frontend origin URL (e.g. http://localhost)"),
    current_user: User = Depends(get_current_user),
):
    resolved_origin = (origin or str(request.base_url)).rstrip("/")
    return oauth.build_authorize_response(
        provider=provider,
        user_id=current_user.id,
        origin=resolved_origin,
    )


@mail_settings_router.get(
    "/oauth/{provider}/callback",
    response_class=HTMLResponse,
    include_in_schema=False,
)
def oauth_provider_callback_endpoint(
    provider: schema.OAuthProvider,
    code: Optional[str] = Query(None),
    state: Optional[str] = Query(None),
    error: Optional[str] = Query(None),
    error_description: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    if error:
        html_content = oauth.render_oauth_callback_html(
            success=False,
            provider=provider,
            message=error_description or error,
        )
        return HTMLResponse(content=html_content)

    if not code or not state:
        html_content = oauth.render_oauth_callback_html(
            success=False,
            provider=provider,
            message="Missing authorization code or state parameter.",
        )
        return HTMLResponse(content=html_content, status_code=400)

    state_payload = oauth.decode_oauth_state_token(state)
    if not state_payload or state_payload.get("provider") != provider:
        html_content = oauth.render_oauth_callback_html(
            success=False,
            provider=provider,
            message="Invalid or expired OAuth state token. Please try connecting again.",
        )
        return HTMLResponse(content=html_content, status_code=400)

    target_origin = str(state_payload.get("origin") or "*")
    try:
        email, resolved_origin = oauth.exchange_code_and_connect(
            db=db, provider=provider, code=code, state_payload=state_payload
        )
        html_content = oauth.render_oauth_callback_html(
            success=True,
            provider=provider,
            email=email,
            target_origin=resolved_origin,
        )
        return HTMLResponse(content=html_content)
    except Exception as exc:
        html_content = oauth.render_oauth_callback_html(
            success=False,
            provider=provider,
            message=str(exc),
            target_origin=target_origin,
        )
        return HTMLResponse(content=html_content, status_code=400)


@mail_settings_router.post(
    "/oauth/exchange",
    response_model=schema.OAuthExchangeResponse,
    summary="Exchange OAuth code & state from a frontend /oauth/callback route",
)
def exchange_oauth_code_endpoint(
    payload: schema.OAuthExchangeRequest,
    db: Session = Depends(get_db),
):
    if payload.error:
        return schema.OAuthExchangeResponse(
            success=False,
            message=payload.error_description or payload.error,
        )

    if not payload.code or not payload.state:
        return schema.OAuthExchangeResponse(
            success=False,
            message="Missing authorization code or state parameter.",
        )

    state_payload = oauth.decode_oauth_state_token(payload.state)
    if not state_payload or state_payload.get("provider") not in ("google", "microsoft"):
        return schema.OAuthExchangeResponse(
            success=False,
            message="Invalid or expired OAuth state token. Please try connecting again.",
        )

    provider = state_payload["provider"]
    try:
        email, _ = oauth.exchange_code_and_connect(
            db=db, provider=provider, code=payload.code, state_payload=state_payload
        )
        return schema.OAuthExchangeResponse(
            success=True,
            provider=provider,
            email=email,
            message=f"Connected {email} via {provider.title()}.",
        )
    except Exception as exc:
        return schema.OAuthExchangeResponse(
            success=False,
            provider=provider,
            message=str(exc),
        )


@mail_settings_router.post(
    "/oauth/{provider}/connect",
    response_model=schema.MailConfigurationResponse,
    summary="Register/connect OAuth 2.0 mail provider account",
)
def connect_oauth_provider_endpoint(
    provider: schema.OAuthProvider,
    payload: schema.OAuthConnectRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    config = apis.update_oauth_connection(
        db,
        user_id=current_user.id,
        provider=provider,
        connected=True,
        email=payload.email or current_user.email,
        refresh_token=payload.refresh_token,
    )
    return apis.serialize_mail_config(config)


@mail_settings_router.delete(
    "/oauth/{provider}",
    response_model=schema.MailConfigurationResponse,
    summary="Disconnect Google or Microsoft OAuth mail integration",
)
def disconnect_oauth_provider_endpoint(
    provider: schema.OAuthProvider,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    config = apis.update_oauth_connection(
        db,
        user_id=current_user.id,
        provider=provider,
        connected=False,
    )
    return apis.serialize_mail_config(config)


# ==============================================================================
# Email Templates Endpoints (/api/v1/email-templates)
# ==============================================================================
@email_templates_router.get(
    "",
    response_model=schema.EmailTemplateListResponse,
    summary="List reusable email templates filtered by category or search keyword",
)
def list_email_templates_endpoint(
    category: Optional[str] = Query(None, description="Filter by client segment category"),
    search: Optional[str] = Query(None, description="Search template name, subject, or body"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items, total = apis.list_templates(
        db, user_id=current_user.id, category=category, search=search
    )
    return schema.EmailTemplateListResponse(total=total, items=items)


@email_templates_router.post(
    "",
    response_model=schema.EmailTemplateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new client-specific HTML email template",
)
def create_email_template_endpoint(
    payload: schema.EmailTemplateCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return apis.create_template(db, current_user.id, payload)


@email_templates_router.get(
    "/{template_id}",
    response_model=schema.EmailTemplateResponse,
    summary="Get a single email template by ID",
)
def get_email_template_endpoint(
    template_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tmpl = apis.get_template_by_id(db, template_id, current_user.id)
    if not tmpl:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Email template not found"
        )
    return tmpl


@email_templates_router.put(
    "/{template_id}",
    response_model=schema.EmailTemplateResponse,
    summary="Update an existing email template",
)
@email_templates_router.patch(
    "/{template_id}",
    response_model=schema.EmailTemplateResponse,
    summary="Partially update an existing email template",
)
def update_email_template_endpoint(
    template_id: int,
    payload: schema.EmailTemplateUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tmpl = apis.get_template_by_id(db, template_id, current_user.id)
    if not tmpl:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Email template not found"
        )
    return apis.update_template(db, tmpl, payload)


@email_templates_router.post(
    "/{template_id}/set-default",
    response_model=schema.EmailTemplateResponse,
    summary="Pin template as the active default for bulk outreach",
)
def set_default_template_endpoint(
    template_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tmpl = apis.get_template_by_id(db, template_id, current_user.id)
    if not tmpl:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Email template not found"
        )
    return apis.set_default_template(db, tmpl)


@email_templates_router.post(
    "/{template_id}/duplicate",
    response_model=schema.EmailTemplateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Clone an existing email template",
)
def duplicate_template_endpoint(
    template_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tmpl = apis.get_template_by_id(db, template_id, current_user.id)
    if not tmpl:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Email template not found"
        )
    return apis.duplicate_template(db, tmpl)


@email_templates_router.delete(
    "/{template_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Soft delete an email template",
)
def delete_email_template_endpoint(
    template_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tmpl = apis.get_template_by_id(db, template_id, current_user.id)
    if not tmpl:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Email template not found"
        )
    apis.delete_template(db, tmpl)
    return None
