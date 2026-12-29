import html
import re
from urllib.parse import quote_plus
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional

from app.mail_settings.models import MailConfiguration


# 1x1 transparent PNG bytes for open tracking pixel
TRANSPARENT_PNG_1X1 = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc`\x00\x00\x00"
    b"\x02\x00\x01\xe2!\xbc3\x00\x00\x00\x00IEND\xaeB`\x82"
)


def interpolate_variables(
    template_text: str,
    contact_name: str,
    company_name: str,
    designation: str,
    industry: str,
    email: str,
) -> str:
    """Replaces dynamic {{variable}} placeholders with contact & company CRM data."""
    replacements = {
        "name": contact_name or "there",
        "company": company_name or "your company",
        "designation": designation or "leader",
        "industry": industry or "your industry",
        "email": email or "",
    }
    pattern = re.compile(r"\{\{\s*(name|company|designation|industry|email)\s*\}\}", re.IGNORECASE)
    return pattern.sub(lambda m: replacements.get(m.group(1).lower(), m.group(0)), template_text)


def strip_html_tags(raw_html: str) -> str:
    """Produces a clean plain-text fallback from HTML body for multi-part MIME emails."""
    text = re.sub(r"<br\s*/?>", "\n", raw_html, flags=re.IGNORECASE)
    text = re.sub(r"</p\s*>", "\n\n", text, flags=re.IGNORECASE)
    text = re.sub(r"</li\s*>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    return html.unescape(text).strip()


def inject_open_and_click_tracking(
    body_html: str,
    tracking_token: Optional[str],
    public_base_url: str,
) -> str:
    """Rewrites outbound HTML links for click tracking and appends a 1x1 open-tracking pixel."""
    base = (public_base_url or "").strip().rstrip("/")
    if not tracking_token or not base or not base.startswith(("http://", "https://")):
        return body_html

    def _rewrite_href(match: re.Match) -> str:
        prefix, url, suffix = match.group(1), match.group(2), match.group(3)
        lowered = url.strip().lower()
        if not lowered.startswith(("http://", "https://")):
            return match.group(0)
        if "/api/v1/outreach/track/" in url:
            return match.group(0)
        encoded = quote_plus(url.strip())
        tracked_url = f"{base}/api/v1/outreach/track/click/{tracking_token}?url={encoded}"
        return f"{prefix}{tracked_url}{suffix}"

    tracked_body = re.sub(
        r'(<a\b[^>]*?\bhref=["\'])([^"\']+)(["\'])',
        _rewrite_href,
        body_html,
        flags=re.IGNORECASE,
    )

    pixel_url = f"{base}/api/v1/outreach/track/open/{tracking_token}.png"
    pixel_tag = (
        f'<img src="{pixel_url}" width="1" height="1" alt="" '
        'style="display:block;width:1px;height:1px;border:0;opacity:0;" />'
    )
    return f"{tracked_body}\n{pixel_tag}"


def build_full_html_and_plain(
    config: MailConfiguration,
    body_html: str,
    tracking_token: Optional[str] = None,
    tracking_base_url: str = "",
) -> tuple[str, str]:
    """Builds complete HTML (with optional open/click tracking) and clean plain-text bodies."""
    plain_text = strip_html_tags(body_html)
    if config.signature:
        plain_text += f"\n\n{config.signature}"

    tracked_body_html = inject_open_and_click_tracking(
        body_html=body_html,
        tracking_token=tracking_token,
        public_base_url=tracking_base_url,
    )

    signature_html = ""
    if config.signature:
        escaped_sig = html.escape(config.signature).replace("\n", "<br/>")
        signature_html = (
            "<div style='margin-top: 24px; padding-top: 12px; border-top: 1px solid #e2e8f0; "
            "font-size: 12px; color: #64748b; font-family: monospace;'>"
            f"{escaped_sig}</div>"
        )

    unsubscribe_html = ""
    if config.include_unsubscribe_link:
        unsubscribe_html = (
            "<div style='margin-top: 16px; padding-top: 8px; border-top: 1px solid #f1f5f9; "
            "font-size: 11px; color: #94a3b8; font-family: sans-serif;'>"
            "You are receiving this business communication from RelateFlow CRM. "
            "Reply with 'Unsubscribe' if you prefer not to receive future outreach."
            "</div>"
        )

    full_html = (
        "<html><body style='font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif; "
        "font-size: 14px; line-height: 1.6; color: #1e293b;'>"
        f"<div>{tracked_body_html}</div>"
        f"{signature_html}"
        f"{unsubscribe_html}"
        "</body></html>"
    )

    return full_html, plain_text


def build_personalized_mime_message(
    config: MailConfiguration,
    recipient_email: str,
    recipient_name: str,
    subject: str,
    body_html: str,
    tracking_token: Optional[str] = None,
    tracking_base_url: str = "",
) -> MIMEMultipart:
    """Builds a MIME multipart/alternative message including signature, opt-out footer, and tracking."""
    sender_email = config.from_email or config.smtp_username or config.google_email or config.microsoft_email or ""
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = f"{config.from_name} <{sender_email}>"
    msg["To"] = f"{recipient_name} <{recipient_email}>" if recipient_name else recipient_email
    if config.reply_to:
        msg["Reply-To"] = config.reply_to

    full_html, plain_text = build_full_html_and_plain(
        config,
        body_html,
        tracking_token=tracking_token,
        tracking_base_url=tracking_base_url,
    )

    msg.attach(MIMEText(plain_text, "plain", "utf-8"))
    msg.attach(MIMEText(full_html, "html", "utf-8"))
    return msg


def get_sender_address(config: MailConfiguration) -> Optional[str]:
    """Resolves the envelope sender email address."""
    return config.from_email or config.smtp_username or None
