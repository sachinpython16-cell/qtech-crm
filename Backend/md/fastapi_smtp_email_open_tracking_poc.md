# Proof of Concept (POC): Email Open Tracking with FastAPI & SMTP

This guide demonstrates how to build a working Proof of Concept (POC) using **FastAPI**, **Python's built-in `smtplib`**, and **SQLite** to send HTML emails via SMTP credentials and automatically update the status to **`Read`** on your dashboard when a recipient opens the email.

---

## 1. Architecture Overview

1. **Send Phase:** FastAPI generates a unique `tracking_id` (UUID), saves the record in the database with `status = "Sent"`, embeds a hidden `1x1` tracking pixel `<img>` tag into the HTML email body, and sends it via SMTP.
2. **Open Phase:** When the customer opens the email, their email client requests the image URL (`GET /api/track/{tracking_id}`).
3. **Update Phase:** FastAPI catches the request, updates the database record to `status = "Read"` with the current timestamp, and returns an invisible 1×1 transparent GIF.
4. **Dashboard Phase:** Your dashboard queries `GET /api/campaigns` to view live statuses (`Sent` vs. `Read`).

---

## 2. Project Setup

### Prerequisites
* Python 3.9+
* SMTP Credentials (e.g., Gmail App Password, Zoho, Hostinger, etc.)
* **Public HTTPS URL:** For testing locally, use **ngrok** or **Cloudflare Tunnel** so external email clients (like Gmail) can reach your local FastAPI server.

### Install Dependencies
```bash
pip install fastapi uvicorn
```

---

## 3. Complete FastAPI POC Code (`main.py`)

Create a file named `main.py` and paste the following complete, runnable code:

```python
import base64
import sqlite3
import smtplib
import uuid
from datetime import datetime, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel, EmailStr

app = FastAPI(title="Email Campaign Open Tracking POC")

# ==========================================
# CONFIGURATION (Update with your details)
# ==========================================
SMTP_HOST = "smtp.gmail.com"
SMTP_PORT = 587
SMTP_USER = "your-email@gmail.com"
SMTP_PASSWORD = "your-16-char-app-password"

# MUST be a public HTTPS URL (e.g., from ngrok) for Gmail/Outlook to load the pixel
PUBLIC_BASE_URL = "https://your-ngrok-id.ngrok-free.app"

# 1x1 Transparent GIF bytes
TRACKING_PIXEL_GIF = base64.b64decode(
    "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
)

# ==========================================
# DATABASE SETUP (SQLite for POC)
# ==========================================
DB_FILE = "campaign_poc.db"

def init_db():
    with sqlite3.connect(DB_FILE) as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS email_logs (
                tracking_id TEXT PRIMARY KEY,
                recipient TEXT NOT NULL,
                subject TEXT NOT NULL,
                status TEXT NOT NULL,
                sent_at TEXT NOT NULL,
                opened_at TEXT
            )
        """)
        conn.commit()

init_db()

# ==========================================
# REQUEST SCHEMA
# ==========================================
class SendEmailRequest(BaseModel):
    recipient: EmailStr
    subject: str
    html_content: str

# ==========================================
# HELPER: SEND EMAIL VIA SMTP
# ==========================================
def send_smtp_email(to_email: str, subject: str, html_body: str):
    msg = MIMEMultipart("alternative")
    msg["From"] = SMTP_USER
    msg["To"] = to_email
    msg["Subject"] = subject

    # Attach HTML body
    msg.attach(MIMEText(html_body, "html"))

    with smtplib.SMTP(SMTP_HOST, SMTP_PORT) as server:
        server.starttls()
        server.login(SMTP_USER, SMTP_PASSWORD)
        server.sendmail(SMTP_USER, to_email, msg.as_string())

# ==========================================
# 1. SEND CAMPAIGN EMAIL ENDPOINT
# ==========================================
@app.post("/api/send-email")
def send_campaign_email(payload: SendEmailRequest):
    tracking_id = str(uuid.uuid4())
    sent_at = datetime.now(timezone.utc).isoformat()

    # Construct the invisible 1x1 tracking pixel URL
    pixel_url = f"{PUBLIC_BASE_URL}/api/track/{tracking_id}"
    tracking_pixel_tag = (
        f'<img src="{pixel_url}" width="1" height="1" alt="" style="display:none;" />'
    )

    # Append pixel to the customer's HTML email
    full_html = f"""
    <html>
      <body>
        {payload.html_content}
        {tracking_pixel_tag}
      </body>
    </html>
    """

    # Save initial 'Sent' status in DB
    with sqlite3.connect(DB_FILE) as conn:
        conn.execute(
            """
            INSERT INTO email_logs (tracking_id, recipient, subject, status, sent_at, opened_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (tracking_id, payload.recipient, payload.subject, "Sent", sent_at, None),
        )
        conn.commit()

    # Send via SMTP
    try:
        send_smtp_email(payload.recipient, payload.subject, full_html)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"SMTP Error: {str(e)}")

    return {
        "message": "Email sent successfully",
        "tracking_id": tracking_id,
        "status": "Sent",
    }

# ==========================================
# 2. TRACKING PIXEL ENDPOINT (Called on Open)
# ==========================================
@app.get("/api/track/{tracking_id}")
def track_email_open(tracking_id: str):
    opened_at = datetime.now(timezone.utc).isoformat()

    with sqlite3.connect(DB_FILE) as conn:
        # Update status to 'Read' only if not already marked read
        conn.execute(
            """
            UPDATE email_logs
            SET status = 'Read', opened_at = ?
            WHERE tracking_id = ? AND status = 'Sent'
            """,
            (opened_at, tracking_id),
        )
        conn.commit()

    # Return 1x1 transparent GIF with no-cache headers
    return Response(
        content=TRACKING_PIXEL_GIF,
        media_type="image/gif",
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
            "Expires": "0",
        },
    )

# ==========================================
# 3. DASHBOARD STATUS ENDPOINT
# ==========================================
@app.get("/api/dashboard")
def get_dashboard_logs():
    with sqlite3.connect(DB_FILE) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            "SELECT * FROM email_logs ORDER BY sent_at DESC"
        ).fetchall()

    return {"emails": [dict(row) for row in rows]}
```

---

## 4. How to Run & Test the POC

### Step 1: Start FastAPI Server
```bash
uvicorn main:app --reload --port 8000
```

### Step 2: Expose Localhost via HTTPS (For Local Testing)
Email providers like Gmail block `http://localhost` images. Expose port `8000` using `ngrok`:
```bash
ngrok http 8000
```
Copy the generated `https://xxxx.ngrok-free.app` URL and update `PUBLIC_BASE_URL` in `main.py`.

### Step 3: Send a Test Email
Trigger the `POST /api/send-email` endpoint using `curl` or Swagger UI (`http://localhost:8000/docs`):

```bash
curl -X POST "http://localhost:8000/api/send-email" \
  -H "Content-Type: application/json" \
  -d '{
    "recipient": "customer@example.com",
    "subject": "Welcome to our Campaign!",
    "html_content": "<h2>Hello!</h2><p>Thanks for joining us.</p>"
  }'
```

### Step 4: Verify Status Change
1. Check `GET http://localhost:8000/api/dashboard` — the status will show **`"Sent"`**.
2. Open the email in your inbox (make sure **"Display images"** is enabled if your client asks).
3. Refresh `GET http://localhost:8000/api/dashboard` — the status will now show **`"Read"`** along with the `opened_at` timestamp.

---

## 5. Production Notes (Moving Beyond POC)
* **Async SMTP:** In production, use `aiosmtplib` or FastAPI `BackgroundTasks` / Celery so sending bulk campaign emails doesn't block your API response.
* **Image Proxy Caching:** Gmail and Apple Mail cache images on their own servers. If you want to track *multiple* opens or unique opens accurately, store an `open_count` column and increment it on every hit, while keeping `first_opened_at` fixed.
* **ngrok Warning Header:** Note that free `ngrok` URLs sometimes show a browser interstitial page unless accessed as an image resource; using a real domain with SSL (e.g., Nginx + Let's Encrypt) avoids any proxy interference.