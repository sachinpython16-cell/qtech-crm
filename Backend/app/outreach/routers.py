from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.auth.apis import get_current_user
from app.auth.models import User
from app.outreach import apis, schema
from app.outreach.mailer import TRANSPARENT_PNG_1X1

router = APIRouter(prefix="/outreach", tags=["Bulk Outreach"])


@router.get(
    "/quota",
    response_model=schema.QuotaStatusResponse,
    summary="Check remaining daily email sending quota",
)
def get_outreach_quota_endpoint(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return apis.get_daily_quota_status(db, current_user.id)


@router.get(
    "/tracking-status",
    response_model=schema.TrackingStatusResponse,
    summary="Check whether live PUBLIC_BASE_URL open tracking is active",
)
def get_outreach_tracking_status_endpoint(
    current_user: User = Depends(get_current_user),
):
    return apis.get_tracking_status()


@router.post(
    "/send-bulk",
    response_model=schema.OutreachCampaignResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Queue and start a bulk personalized outreach campaign",
)
def send_bulk_outreach_endpoint(
    payload: schema.BulkSendRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    campaign = apis.create_and_start_bulk_campaign(
        db=db,
        user_id=current_user.id,
        payload=payload,
        background_tasks=background_tasks,
    )
    return apis.serialize_campaign(campaign)


@router.get(
    "/campaigns",
    response_model=schema.OutreachCampaignListResponse,
    summary="List historical bulk outreach campaigns",
)
def list_campaigns_endpoint(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items, total = apis.list_campaigns(db, current_user.id, skip=skip, limit=limit)
    serialized = [apis.serialize_campaign_summary(c) for c in items]
    return schema.OutreachCampaignListResponse(total=total, items=serialized)


@router.get(
    "/campaigns/{campaign_id}",
    response_model=schema.OutreachCampaignResponse,
    summary="Poll live campaign progress and per-recipient delivery logs",
)
def get_campaign_status_endpoint(
    campaign_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    campaign = apis.get_campaign_by_id(db, campaign_id, current_user.id)
    if not campaign:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Outreach campaign not found"
        )
    return apis.serialize_campaign(campaign)


@router.post(
    "/campaigns/{campaign_id}/retry-failed",
    response_model=schema.OutreachCampaignResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Re-queue only failed recipients of a finished campaign",
)
def retry_failed_campaign_endpoint(
    campaign_id: int,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    campaign = apis.retry_failed_campaign(
        db=db,
        campaign_id=campaign_id,
        user_id=current_user.id,
        background_tasks=background_tasks,
    )
    return apis.serialize_campaign(campaign)


@router.post(
    "/campaigns/{campaign_id}/send-followup",
    response_model=schema.OutreachCampaignResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Manually send Template B follow-up only to contacts who read Template A",
)
def send_manual_followup_endpoint(
    campaign_id: int,
    payload: schema.ManualFollowUpRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    campaign = apis.trigger_manual_followup(
        db=db,
        campaign_id=campaign_id,
        user_id=current_user.id,
        payload=payload,
        background_tasks=background_tasks,
    )
    return apis.serialize_campaign(campaign)


@router.get(
    "/track/open/{tracking_token}",
    summary="Public 1x1 tracking pixel endpoint recording email open events (extensionless alias)",
    include_in_schema=True,
)
@router.get(
    "/track/open/{tracking_token}.png",
    summary="Public 1x1 tracking pixel endpoint recording email open events",
    include_in_schema=True,
)
def track_email_open_endpoint(
    tracking_token: str,
    db: Session = Depends(get_db),
):
    clean_token = tracking_token.strip().removesuffix(".png").removesuffix(".gif")
    apis.record_email_open(db, clean_token, is_click=False)
    return Response(
        content=TRANSPARENT_PNG_1X1,
        media_type="image/png",
        headers={
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "Pragma": "no-cache",
            "Expires": "0",
        },
    )


@router.get(
    "/track/click/{tracking_token}",
    summary="Public link-click tracker recording engagement before redirecting",
)
def track_email_click_endpoint(
    tracking_token: str,
    url: str = Query(..., description="Destination HTTP/HTTPS URL"),
    db: Session = Depends(get_db),
):
    clean_url = url.strip()
    if not clean_url.lower().startswith(("http://", "https://")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only http:// and https:// redirect targets are supported.",
        )
    apis.record_email_open(db, tracking_token, is_click=True)
    return RedirectResponse(url=clean_url, status_code=status.HTTP_302_FOUND)
