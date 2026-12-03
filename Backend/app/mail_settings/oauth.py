import base64
import html
import json
import os
from datetime import timedelta
from email.mime.multipart import MIMEMultipart
from typing import Any, Dict, Optional, Tuple
from urllib.parse import urlencode

import httpx
from dotenv import dotenv_values
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from app.config import ALGORITHM, SECRET_KEY, now_utc, settings
from app.mail_settings.models import MailConfiguration
from app.mail_settings.schema import OAuthAuthorizeResponse, OAuthProvider
from app.mail_settings.security import decrypt_secret, encrypt_secret


GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo"
GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"

MICROSOFT_AUTH_TEMPLATE = "https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize"
MICROSOFT_TOKEN_TEMPLATE = "https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token"
MICROSOFT_USERINFO_URL = "https://graph.microsoft.com/v1.0/me"
MICROSOFT_SEND_URL = "https://graph.microsoft.com/v1.0/me/sendMail"


def _read_env_value(key: str, default: str = "") -> str:
    """Reads live .env override first (supports mounted .env edits), then settings/environ."""
    env_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), ".env")
    if os.path.isfile(env_path):
        vals = dotenv_values(env_path)
        if vals.get(key):
            return str(vals[key]).strip()
    return str(os.getenv(key) or getattr(settings, key, default) or default).strip()


def get_oauth_provider_config(
    provider: OAuthProvider, origin: str = "http://localhost"
) -> Dict[str, str]:
    """Resolves OAuth Client ID, Secret, Tenant, and Redirect URI for Google or Microsoft."""
    clean_origin = origin.rstrip("/")
    if provider == "google":
        return {
            "client_id": _read_env_value("GOOGLE_CLIENT_ID"),
            "client_secret": _read_env_value("GOOGLE_CLIENT_SECRET"),
            "redirect_uri": _read_env_value("GOOGLE_REDIRECT_URI")
            or f"{clean_origin}/api/v1/mail-settings/oauth/google/callback",
            "tenant_id": "",
        }
    return {
        "client_id": _read_env_value("MICROSOFT_CLIENT_ID"),
        "client_secret": _read_env_value("MICROSOFT_CLIENT_SECRET"),
        "redirect_uri": _read_env_value("MICROSOFT_REDIRECT_URI")
        or f"{clean_origin}/api/v1/mail-settings/oauth/microsoft/callback",
        "tenant_id": _read_env_value("MICROSOFT_TENANT_ID", "common") or "common",
    }


def create_oauth_state_token(
    user_id: int, provider: OAuthProvider, redirect_uri: str, origin: str
) -> str:
    """Creates a short-lived signed JWT state parameter for CSRF protection."""
    payload = {
        "sub": str(user_id),
        "user_id": user_id,
        "provider": provider,
        "redirect_uri": redirect_uri,
        "origin": origin.rstrip("/"),
        "type": "mail_oauth_state",
        "exp": now_utc() + timedelta(minutes=15),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def decode_oauth_state_token(state: str) -> Optional[Dict[str, Any]]:
    """Verifies and decodes the OAuth state JWT."""
    try:
        payload = jwt.decode(state, SECRET_KEY, algorithms=[ALGORITHM])
        if payload.get("type") != "mail_oauth_state":
            return None
        return payload
    except JWTError:
        return None


def build_authorize_response(
    provider: OAuthProvider, user_id: int, origin: str
) -> OAuthAuthorizeResponse:
    """Builds the consent popup authorization URL or reports missing app credentials."""
    cfg = get_oauth_provider_config(provider, origin)
    if not cfg["client_id"] or not cfg["client_secret"]:
        env_prefix = "GOOGLE" if provider == "google" else "MICROSOFT"
        provider_label = "Google Workspace" if provider == "google" else "Microsoft 365"
        return OAuthAuthorizeResponse(
            configured=False,
            provider=provider,
            auth_url=None,
            redirect_uri=cfg["redirect_uri"],
            message=(
                f"{provider_label} OAuth credentials ({env_prefix}_CLIENT_ID and "
                f"{env_prefix}_CLIENT_SECRET) are not set in Backend/.env yet."
            ),
        )

    state = create_oauth_state_token(user_id, provider, cfg["redirect_uri"], origin)
    if provider == "google":
        params = {
            "client_id": cfg["client_id"],
            "redirect_uri": cfg["redirect_uri"],
            "response_type": "code",
            "scope": (
                "https://www.googleapis.com/auth/gmail.send "
                "https://www.googleapis.com/auth/userinfo.email openid"
            ),
            "access_type": "offline",
            "prompt": "consent",
            "include_granted_scopes": "true",
            "state": state,
        }
        auth_url = f"{GOOGLE_AUTH_URL}?{urlencode(params)}"
    else:
        params = {
            "client_id": cfg["client_id"],
            "redirect_uri": cfg["redirect_uri"],
            "response_type": "code",
            "scope": "offline_access Mail.Send User.Read",
            "response_mode": "query",
            "prompt": "select_account",
            "state": state,
        }
        base_ms_url = MICROSOFT_AUTH_TEMPLATE.format(tenant=cfg["tenant_id"])
        auth_url = f"{base_ms_url}?{urlencode(params)}"

    return OAuthAuthorizeResponse(
        configured=True,
        provider=provider,
        auth_url=auth_url,
        redirect_uri=cfg["redirect_uri"],
        message="OAuth authorization URL generated.",
    )


def exchange_code_and_connect(
    db: Session, provider: OAuthProvider, code: str, state_payload: Dict[str, Any]
) -> Tuple[str, str]:
    """Exchanges OAuth authorization code for tokens, fetches mailbox email, and saves encrypted."""
    user_id = int(state_payload["user_id"])
    redirect_uri = str(state_payload["redirect_uri"])
    origin = str(state_payload.get("origin") or "http://localhost")
    cfg = get_oauth_provider_config(provider, origin)

    if not cfg["client_id"] or not cfg["client_secret"]:
        raise ValueError(f"OAuth credentials for {provider} are missing on server.")

    with httpx.Client(timeout=20.0) as client:
        if provider == "google":
            token_resp = client.post(
                GOOGLE_TOKEN_URL,
                data={
                    "client_id": cfg["client_id"],
                    "client_secret": cfg["client_secret"],
                    "code": code,
                    "grant_type": "authorization_code",
                    "redirect_uri": redirect_uri,
                },
            )
            token_data = token_resp.json()
            if token_resp.status_code >= 400 or "access_token" not in token_data:
                err_desc = token_data.get("error_description") or token_data.get("error") or token_resp.text
                raise ValueError(f"Google token exchange failed: {err_desc}")

            access_token = token_data["access_token"]
            refresh_token = token_data.get("refresh_token")

            profile_resp = client.get(
                GOOGLE_USERINFO_URL,
                headers={"Authorization": f"Bearer {access_token}"},
            )
            profile = profile_resp.json()
            email = profile.get("email") or ""
        else:
            token_url = MICROSOFT_TOKEN_TEMPLATE.format(tenant=cfg["tenant_id"])
            token_resp = client.post(
                token_url,
                data={
                    "client_id": cfg["client_id"],
                    "client_secret": cfg["client_secret"],
                    "code": code,
                    "grant_type": "authorization_code",
                    "redirect_uri": redirect_uri,
                    "scope": "offline_access Mail.Send User.Read",
                },
            )
            token_data = token_resp.json()
            if token_resp.status_code >= 400 or "access_token" not in token_data:
                err_desc = token_data.get("error_description") or token_data.get("error") or token_resp.text
                raise ValueError(f"Microsoft token exchange failed: {err_desc}")

            access_token = token_data["access_token"]
            refresh_token = token_data.get("refresh_token")

            profile_resp = client.get(
                MICROSOFT_USERINFO_URL,
                headers={"Authorization": f"Bearer {access_token}"},
            )
            profile = profile_resp.json()
            email = profile.get("mail") or profile.get("userPrincipalName") or ""

    config = (
        db.query(MailConfiguration)
        .filter(MailConfiguration.user_id == user_id)
        .first()
    )
    if not config:
        config = MailConfiguration(user_id=user_id, auth_mode="oauth")
        db.add(config)

    now = now_utc()
    config.auth_mode = "oauth"
    if provider == "google":
        config.google_connected = True
        config.google_email = email or config.google_email
        config.google_connected_at = now
        if refresh_token:
            config.google_refresh_token_encrypted = encrypt_secret(refresh_token)
    else:
        config.microsoft_connected = True
        config.microsoft_email = email or config.microsoft_email
        config.microsoft_connected_at = now
        if refresh_token:
            config.microsoft_refresh_token_encrypted = encrypt_secret(refresh_token)

    if email and not config.from_email:
        config.from_email = email

    db.commit()
    return email, origin


def refresh_oauth_access_token(
    provider: OAuthProvider, encrypted_refresh_token: str, origin: str = "http://localhost"
) -> str:
    """Refreshes a short-lived OAuth access token from an encrypted refresh token."""
    refresh_token = decrypt_secret(encrypted_refresh_token)
    if not refresh_token:
        raise ValueError(f"{provider.title()} refresh token is missing. Reconnect your account.")

    cfg = get_oauth_provider_config(provider, origin)
    if not cfg["client_id"] or not cfg["client_secret"]:
        raise ValueError(f"{provider.title()} OAuth app credentials are not configured in .env.")

    with httpx.Client(timeout=15.0) as client:
        if provider == "google":
            resp = client.post(
                GOOGLE_TOKEN_URL,
                data={
                    "client_id": cfg["client_id"],
                    "client_secret": cfg["client_secret"],
                    "refresh_token": refresh_token,
                    "grant_type": "refresh_token",
                },
            )
        else:
            token_url = MICROSOFT_TOKEN_TEMPLATE.format(tenant=cfg["tenant_id"])
            resp = client.post(
                token_url,
                data={
                    "client_id": cfg["client_id"],
                    "client_secret": cfg["client_secret"],
                    "refresh_token": refresh_token,
                    "grant_type": "refresh_token",
                    "scope": "offline_access Mail.Send User.Read",
                },
            )

    data = resp.json()
    if resp.status_code >= 400 or "access_token" not in data:
        err = data.get("error_description") or data.get("error") or resp.text
        raise ValueError(f"Failed to refresh {provider} access token: {err}")
    return str(data["access_token"])


def get_active_oauth_sender(config: MailConfiguration) -> Tuple[OAuthProvider, str, str]:
    """Selects active connected OAuth provider and returns (provider, email, encrypted_refresh_token)."""
    if config.google_connected and config.google_refresh_token_encrypted:
        return ("google", config.google_email or "", config.google_refresh_token_encrypted)
    if config.microsoft_connected and config.microsoft_refresh_token_encrypted:
        return ("microsoft", config.microsoft_email or "", config.microsoft_refresh_token_encrypted)
    if config.google_connected or config.microsoft_connected:
        raise ValueError(
            "OAuth account has no refresh token stored. Disconnect and re-authorize via OAuth popup."
        )
    raise ValueError("No OAuth provider connected. Connect Google Workspace or Microsoft 365 first.")


def send_via_oauth_provider(
    provider: OAuthProvider,
    access_token: str,
    mime_msg: Optional[MIMEMultipart],
    recipient_email: str,
    subject: str,
    html_body: str,
    reply_to: Optional[str] = None,
) -> None:
    """Dispatches an email using Gmail API or Microsoft Graph sendMail API."""
    with httpx.Client(timeout=20.0) as client:
        if provider == "google":
            if not mime_msg:
                raise ValueError("MIME message is required for Gmail API dispatch.")
            raw_encoded = base64.urlsafe_b64encode(mime_msg.as_bytes()).decode("utf-8")
            resp = client.post(
                GMAIL_SEND_URL,
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "Content-Type": "application/json",
                },
                json={"raw": raw_encoded},
            )
            if resp.status_code >= 400:
                raise ValueError(f"Gmail API send failed ({resp.status_code}): {resp.text}")
        else:
            payload: Dict[str, Any] = {
                "message": {
                    "subject": subject,
                    "body": {"contentType": "HTML", "content": html_body},
                    "toRecipients": [{"emailAddress": {"address": recipient_email}}],
                },
                "saveToSentItems": True,
            }
            if reply_to:
                payload["message"]["replyTo"] = [{"emailAddress": {"address": reply_to}}]
            resp = client.post(
                MICROSOFT_SEND_URL,
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            if resp.status_code >= 400:
                raise ValueError(f"Microsoft Graph send failed ({resp.status_code}): {resp.text}")


def render_oauth_callback_html(
    success: bool, provider: str, email: str = "", message: str = "", target_origin: str = "*"
) -> str:
    """Renders a lightweight self-closing HTML page that sends result to window.opener."""
    payload = json.dumps(
        {
            "type": "RELATEFLOW_OAUTH_RESULT",
            "success": success,
            "provider": provider,
            "email": email,
            "message": message,
        }
    )
    safe_title = "Mail Account Connected" if success else "Authorization Failed"
    safe_msg = html.escape(
        f"Connected {email} via {provider.title()}." if success else (message or "OAuth authorization failed.")
    )
    safe_origin = json.dumps(target_origin or "*")

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>{safe_title}</title>
  <style>
    body {{ font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background: #f8fafc; color: #0f172a; }}
    .card {{ background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 28px 32px; max-width: 420px; text-align: center; box-shadow: 0 10px 25px rgba(15,23,42,0.08); }}
    .badge {{ display: inline-block; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; margin-bottom: 12px; background: {"#dcfce7" if success else "#fee2e2"}; color: {"#166534" if success else "#991b1b"}; }}
    p {{ font-size: 13px; color: #475569; line-height: 1.5; }}
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">{safe_title}</div>
    <p>{safe_msg}</p>
    <p style="font-size:11px;color:#94a3b8;margin-top:14px;">This window will close automatically...</p>
  </div>
  <script>
    (function() {{
      try {{
        if (window.opener && !window.opener.closed) {{
          window.opener.postMessage({payload}, {safe_origin});
        }}
      }} catch (e) {{}}
      setTimeout(function() {{ window.close(); }}, 1200);
    }})();
  </script>
</body>
</html>"""
