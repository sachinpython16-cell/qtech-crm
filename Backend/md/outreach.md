# Bulk Outreach & Campaigns API Documentation

Base URL: `http://localhost:8000/api/v1/outreach`

Interactive Swagger Docs: `http://localhost:8000/docs`

All endpoints require the Bearer authentication header:
```http
Authorization: Bearer <access_token>
```

---

## Overview
Handles personalized bulk email dispatch to selected CRM contacts (`ContactPerson` records), enforces daily sending limits configured in Mail Settings, tracks per-recipient delivery status asynchronously via FastAPI `BackgroundTasks`, and optionally logs delivered emails to `InteractionLog` and updates each contact's `last_contacted_date`.

Supported dynamic placeholders inside `subject` and `body_html`:
- `{{name}}` — Contact person's full name
- `{{company}}` — Associated company name
- `{{designation}}` — Contact person's role/title
- `{{industry}}` — Associated company's industry
- `{{email}}` — Contact person's email address

---

## 1. Check Daily Sending Quota

**Short Description**: Returns the authenticated user's configured daily sending limit, how many emails were successfully dispatched today (UTC), and remaining quota.

- **Method**: `GET`
- **URL**: `/api/v1/outreach/quota`
- **Headers**:
  ```http
  Authorization: Bearer <access_token>
  ```
- **Path Parameters**: None
- **Query Parameters**: None
- **Request Body**: None

### Responses

#### `200 OK`
```json
{
  "daily_limit": 150,
  "sent_today": 12,
  "remaining_today": 138
}
```

---

## 2. Queue & Start Bulk Outreach Campaign

**Short Description**: Validates Mail Settings and selected contacts, creates an `OutreachCampaign` and per-recipient `OutreachRecipientLog` entries (marking contacts without email addresses as `skipped_no_email`), checks daily quota, and starts background SMTP delivery.

- **Method**: `POST`
- **URL**: `/api/v1/outreach/send-bulk`
- **Headers**:
  ```http
  Authorization: Bearer <access_token>
  Content-Type: application/json
  ```

### Request Body
```json
{
  "contact_ids": [1, 2, 5],
  "subject": "Project Collaboration & Inquiry for {{company}}",
  "body_html": "<p>Dear <strong>{{name}}</strong>,</p><p>Reaching out regarding {{company}}...</p>",
  "template_id": 1,
  "log_interactions": true
}
```

| Field | Type | Required | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `contact_ids` | `array<integer>` | Yes | - | Non-empty list of CRM contact IDs to target |
| `subject` | `string` | Yes | - | Email subject line (supports dynamic tags) |
| `body_html` | `string` | Yes | - | Personalized HTML email content (supports dynamic tags) |
| `template_id` | `integer` | No | `null` | Optional reference ID of the email template used |
| `log_interactions` | `boolean` | No | `true` | Auto-creates `"Email Thread"` entries in `InteractionLog` and updates `last_contacted_date` |

### Responses

#### `202 Accepted`
```json
{
  "id": 10,
  "user_id": 1,
  "template_id": 1,
  "subject": "Project Collaboration & Inquiry for {{company}}",
  "body_html": "<p>Dear <strong>{{name}}</strong>,</p>...",
  "status": "queued",
  "total_recipients": 3,
  "sent_count": 0,
  "failed_count": 0,
  "skipped_count": 1,
  "error_message": null,
  "created_at": "2026-12-01T07:45:00Z",
  "completed_at": null,
  "progress_percent": 33,
  "logs": [
    {
      "id": 101,
      "campaign_id": 10,
      "contact_id": 1,
      "company_id": 1,
      "contact_name": "Sarah Connor",
      "company_name": "Acme Innovations Ltd",
      "recipient_email": "sarah.connor@acme.com",
      "status": "pending",
      "error_message": null,
      "sent_at": null
    },
    {
      "id": 102,
      "campaign_id": 10,
      "contact_id": 5,
      "company_id": 2,
      "contact_name": "Ajat Patel",
      "company_name": "Karmaleen",
      "recipient_email": null,
      "status": "skipped_no_email",
      "error_message": "Missing email address in CRM directory",
      "sent_at": null
    }
  ]
}
```

#### `400 Bad Request` (Incomplete SMTP / OAuth configuration)
```json
{
  "detail": "SMTP settings are incomplete. Please configure SMTP host, username, and password in Mail Settings."
}
```

#### `404 Not Found` (No matching contacts)
```json
{
  "detail": "No matching contacts found for this account."
}
```

#### `429 Too Many Requests` (Daily sending limit exceeded)
```json
{
  "detail": "Daily sending limit reached (145/150 sent today, 5 remaining). Adjust daily limit in Settings or send smaller batches."
}
```

---

## 3. List Bulk Outreach Campaigns

**Short Description**: Retrieves paginated historical bulk outreach campaigns for the authenticated user, ordered newest first.

- **Method**: `GET`
- **URL**: `/api/v1/outreach/campaigns`

### Query Parameters
| Parameter | Type | Required | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `skip` | `integer` | No | `0` | Pagination offset |
| `limit` | `integer` | No | `50` | Pagination limit (max `200`) |

### Responses

#### `200 OK`
```json
{
  "total": 1,
  "items": [
    {
      "id": 10,
      "user_id": 1,
      "template_id": 1,
      "subject": "Project Collaboration & Inquiry for {{company}}",
      "status": "completed",
      "total_recipients": 3,
      "sent_count": 2,
      "failed_count": 0,
      "skipped_count": 1,
      "progress_percent": 100,
      "error_message": null,
      "created_at": "2026-12-01T07:45:00Z",
      "completed_at": "2026-12-01T07:45:04Z"
    }
  ]
}
```

---

## 4. Poll Campaign Status & Per-Recipient Delivery Logs

**Short Description**: Fetches live campaign progress (`progress_percent`, counts, and individual recipient delivery outcomes) for polling during dispatch or auditing historical runs.

- **Method**: `GET`
- **URL**: `/api/v1/outreach/campaigns/{campaign_id}`

### Path Parameters
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `campaign_id` | `integer` | Yes | ID of the outreach campaign |

### Responses

#### `200 OK`
```json
{
  "id": 10,
  "user_id": 1,
  "template_id": 1,
  "subject": "Project Collaboration & Inquiry for {{company}}",
  "body_html": "<p>Dear <strong>{{name}}</strong>,</p>...",
  "status": "completed",
  "total_recipients": 3,
  "sent_count": 2,
  "failed_count": 0,
  "skipped_count": 1,
  "error_message": null,
  "created_at": "2026-12-01T07:45:00Z",
  "completed_at": "2026-12-01T07:45:04Z",
  "progress_percent": 100,
  "logs": [
    {
      "id": 101,
      "campaign_id": 10,
      "contact_id": 1,
      "company_id": 1,
      "contact_name": "Sarah Connor",
      "company_name": "Acme Innovations Ltd",
      "recipient_email": "sarah.connor@acme.com",
      "status": "sent",
      "error_message": null,
      "sent_at": "2026-12-01T07:45:02Z"
    }
  ]
}
```

#### `404 Not Found`
```json
{
  "detail": "Outreach campaign not found"
}
```

---

## 5. Retry Failed Recipients

**Short Description**: Re-queues only recipients whose status is `failed` (with a valid email address) in a completed/failed campaign without re-sending to contacts who already received the email.

- **Method**: `POST`
- **URL**: `/api/v1/outreach/campaigns/{campaign_id}/retry-failed`

### Path Parameters
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `campaign_id` | `integer` | Yes | ID of the outreach campaign |

### Responses

#### `202 Accepted`
Returns the updated `OutreachCampaignResponse` with `status: "queued"` and failed recipient logs reset to `pending`.

#### `400 Bad Request`
```json
{
  "detail": "No failed recipients with email addresses found to retry."
}
```

#### `409 Conflict`
```json
{
  "detail": "Campaign is still running in the background."
}
```

---

## 6. Send Manual Template B Follow-Up to Readers

**Short Description**: Sends **Template B** only to contacts who opened/read **Template A** and have not yet received Template B.

- **Method**: `POST`
- **URL**: `/api/v1/outreach/campaigns/{campaign_id}/send-followup`

### Request Body
```json
{
  "followup_template_id": 2,
  "followup_subject": "Following up, {{name}}",
  "followup_body_html": "<p>Hi {{name}}, saw you opened our intro note...</p>",
  "log_interactions": true
}
```

#### `202 Accepted`
Creates Step 2 recipient logs linked via `parent_log_id`, dispatches Template B concurrently in the background, and returns updated `OutreachCampaignResponse`.

---

## 7. Open & Click Tracking Endpoints (Public)

- **Open Pixel**: `GET /api/v1/outreach/track/open/{tracking_token}.png` — Records `opened_at` / `open_count`, schedules auto Template B when `followup_mode == "auto_on_read"`, and returns a `1x1` transparent PNG.
- **Click Redirect**: `GET /api/v1/outreach/track/click/{tracking_token}?url=https://...` — Records `click_count` and read event before redirecting `302` to the target `http(s)` URL.
