# Mail Settings & Email Templates API Documentation

Base URLs:
- `http://localhost:8000/api/v1/mail-settings`
- `http://localhost:8000/api/v1/email-templates`

Interactive Swagger Docs: `http://localhost:8000/docs`

All endpoints require the Bearer authentication header:
```http
Authorization: Bearer <access_token>
```

---

## Overview
Manages each user's outbound mail server configuration (SMTP credentials encrypted at rest using Fernet, or OAuth 2.0 provider linkage), sender identity (`from_name`, `from_email`, `reply_to`), HTML email signature, daily sending limits, and reusable client-segmented HTML email templates (`builders`, `corporate`, `followup`, `vendors`, `custom`).

---

## PART A: Mail Settings (`/api/v1/mail-settings`)

## 1. Get Mail Configuration

**Short Description**: Retrieves the authenticated user's mail delivery configuration. Automatically initializes default settings on first access. Sensitive passwords are never exposed in the response (`has_password` indicates whether a credential is saved).

- **Method**: `GET`
- **URL**: `/api/v1/mail-settings`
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
  "id": 1,
  "user_id": 1,
  "auth_mode": "smtp",
  "smtp": {
    "host": "smtp.gmail.com",
    "port": 587,
    "encryption": "tls",
    "username": "outreach@relateflow.io",
    "password": null,
    "has_password": true,
    "from_name": "RelateFlow CRM Outreach",
    "from_email": "outreach@relateflow.io",
    "reply_to": "contact@relateflow.io"
  },
  "oauth": {
    "google": {
      "provider": "google",
      "connected": false,
      "connected_email": null,
      "connected_at": null
    },
    "microsoft": {
      "provider": "microsoft",
      "connected": false,
      "connected_email": null,
      "connected_at": null
    }
  },
  "daily_sending_limit": 150,
  "include_unsubscribe_link": true,
  "signature": "--\nSent via RelateFlow B2B CRM Portal\nConfidential Business Communication",
  "updated_at": "2026-12-01T07:30:00Z"
}
```

---

## 2. Update Mail Configuration

**Short Description**: Updates delivery mode (`smtp` or `oauth`), SMTP host/credentials, sender identity, signature, or daily sending quota. If `smtp.password` is omitted or `null`, the existing encrypted password is preserved unless `clear_password: true` is sent.

- **Method**: `PUT`
- **URL**: `/api/v1/mail-settings`
- **Headers**:
  ```http
  Authorization: Bearer <access_token>
  Content-Type: application/json
  ```
- **Path Parameters**: None
- **Query Parameters**: None

### Request Body *(All fields optional)*
```json
{
  "auth_mode": "smtp",
  "smtp": {
    "host": "smtp.gmail.com",
    "port": 587,
    "encryption": "tls",
    "username": "outreach@qtech.com",
    "password": "your-16-char-app-password",
    "clear_password": false,
    "from_name": "Qtech Business Development",
    "from_email": "outreach@qtech.com",
    "reply_to": "sales@qtech.com"
  },
  "daily_sending_limit": 200,
  "include_unsubscribe_link": true,
  "signature": "Warm regards,\nQtech Business Development Team"
}
```

| Field | Type | Required | Allowed Values / Range | Description |
| :--- | :--- | :--- | :--- | :--- |
| `auth_mode` | `string` | No | `"smtp"`, `"oauth"` | Primary outbound delivery method |
| `smtp.host` | `string` | No | - | SMTP server hostname |
| `smtp.port` | `integer` | No | `1`–`65535` | SMTP port (`587` TLS, `465` SSL, `25` Plain) |
| `smtp.encryption` | `string` | No | `"tls"`, `"ssl"`, `"none"` | Transport security protocol |
| `smtp.username` | `string` | No | - | SMTP login username or email |
| `smtp.password` | `string` | No | - | Write-only; encrypted with Fernet at rest |
| `smtp.clear_password` | `boolean` | No | `true` / `false` | Clears stored SMTP password when `true` |
| `smtp.from_name` | `string` | No | - | Sender display name |
| `smtp.from_email` | `string` | No | - | Sender email address |
| `smtp.reply_to` | `string` | No | - | Optional reply-to email address |
| `daily_sending_limit` | `integer` | No | `1`–`5000` | Daily outbound email cap |
| `include_unsubscribe_link` | `boolean` | No | `true` / `false` | Appends opt-out notice footer |
| `signature` | `string` | No | - | Global email signature appended to outreach emails |

### Responses

#### `200 OK`
Returns the updated `MailConfigurationResponse` object (same structure as `GET /api/v1/mail-settings`).

---

## 3. Test Mail Connection

**Short Description**: Verifies SMTP authentication handshake (or OAuth connection status) and optionally dispatches a verification email to `recipient_email`.

- **Method**: `POST`
- **URL**: `/api/v1/mail-settings/test`
- **Headers**:
  ```http
  Authorization: Bearer <access_token>
  Content-Type: application/json
  ```

### Request Body
```json
{
  "recipient_email": "verify@example.com",
  "send_sample_email": true
}
```

| Field | Type | Required | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `recipient_email` | `string (email)` | Yes | - | Destination email for the test verification message |
| `send_sample_email` | `boolean` | No | `true` | If `true`, dispatches a verification email after login handshake |

### Responses

#### `200 OK`
```json
{
  "success": true,
  "message": "Test email dispatched to verify@example.com! SMTP handshake with smtp.gmail.com:587 succeeded."
}
```

---

## 4. OAuth 2.0 Authorization Popup, Callback & Disconnect

**Short Description**: Generates the Google / Microsoft OAuth 2.0 consent URL for the browser popup, handles the authorization code callback to save encrypted refresh tokens, and allows connecting/disconnecting providers.

### Get Authorization Popup URL
- **Method**: `GET`
- **URL**: `/api/v1/mail-settings/oauth/{provider}/authorize`
- **Query Parameter**: `origin` (e.g. `http://localhost`)
- **Response (`200 OK`)**:
  ```json
  {
    "configured": true,
    "provider": "google",
    "auth_url": "https://accounts.google.com/o/oauth2/v2/auth?...",
    "redirect_uri": "http://localhost/api/v1/mail-settings/oauth/google/callback",
    "message": "OAuth authorization URL generated."
  }
  ```
  *(If OAuth Client ID/Secret are not set in `Backend/.env`, returns `"configured": false` with the exact `redirect_uri` for setup.)*

### OAuth Provider Callback *(Backend Redirect Target)*
- **Method**: `GET`
- **URL**: `/api/v1/mail-settings/oauth/{provider}/callback`
- Exchanges `code` for `access_token` + `refresh_token`, fetches the connected mailbox email, saves encrypted `refresh_token` in `mail_configurations`, and posts `{ "type": "RELATEFLOW_OAUTH_RESULT", "success": true, "provider": "...", "email": "..." }` back to `window.opener`.

### Frontend OAuth Code Exchange *(When Redirect URI is Frontend `/oauth/callback`)*
- **Method**: `POST`
- **URL**: `/api/v1/mail-settings/oauth/exchange`
- Accepts `{ code, state, error, error_description }` forwarded by the frontend `/oauth/callback` route (`OAuthCallbackView.tsx`) so custom redirect URIs like `http://localhost:5173/oauth/callback` or `http://localhost/oauth/callback` also work seamlessly.

### Manual Connect Provider
- **Method**: `POST`
- **URL**: `/api/v1/mail-settings/oauth/{provider}/connect`

### Disconnect Provider
- **Method**: `DELETE`
- **URL**: `/api/v1/mail-settings/oauth/{provider}`

### Path Parameters
| Parameter | Type | Required | Allowed Values | Description |
| :--- | :--- | :--- | :--- | :--- |
| `provider` | `string` | Yes | `"google"`, `"microsoft"` | OAuth provider identifier |

### Request Body *(Connect only, optional fields)*
```json
{
  "email": "admin@qtech.com",
  "refresh_token": "1//0g..."
}
```

### Responses
#### `200 OK`
Returns the updated `MailConfigurationResponse`.

---

## PART B: Email Templates (`/api/v1/email-templates`)

## 5. List Email Templates

**Short Description**: Lists active manually created HTML email templates for the current user, ordered by `is_default` first. Starts empty (`total: 0`) until the user creates templates.

- **Method**: `GET`
- **URL**: `/api/v1/email-templates`

### Query Parameters
| Parameter | Type | Required | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `category` | `string` | No | `null` | Filter by `"builders"`, `"corporate"`, `"followup"`, `"vendors"`, `"custom"`, or `"all"` |
| `search` | `string` | No | `null` | Case-insensitive keyword search across `name`, `subject`, and `body` |

### Responses

#### `200 OK`
```json
{
  "total": 1,
  "items": [
    {
      "id": 1,
      "user_id": 1,
      "name": "🏗️ Builder Project Collaboration Pitch",
      "category": "builders",
      "subject": "Project Collaboration & Inquiry for {{company}}",
      "body": "<p>Dear <strong>{{name}}</strong>,</p>...",
      "is_default": true,
      "created_at": "2026-12-01T07:30:00Z",
      "updated_at": null
    }
  ]
}
```

---

## 6. Create Email Template

**Short Description**: Creates a new client-segmented HTML email template supporting dynamic placeholders (`{{name}}`, `{{company}}`, `{{designation}}`, `{{industry}}`, `{{email}}`).

- **Method**: `POST`
- **URL**: `/api/v1/email-templates`

### Request Body
```json
{
  "name": "🏗️ High-Rise Site Automation Scope",
  "category": "builders",
  "subject": "Collaboration Scope for {{company}}",
  "body": "<p>Dear <strong>{{name}}</strong>,</p><p>Reaching out regarding {{company}}...</p>",
  "is_default": false
}
```

| Field | Type | Required | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `name` | `string` | Yes | - | Template display name |
| `category` | `string` | No | `"custom"` | `"builders"`, `"corporate"`, `"followup"`, `"vendors"`, `"custom"` |
| `subject` | `string` | Yes | - | Email subject line (supports `{{tags}}`) |
| `body` | `string` | Yes | - | HTML template body (supports `{{tags}}`) |
| `is_default` | `boolean` | No | `false` | If `true`, pins as active default and unpins previous default |

### Responses

#### `201 Created`
Returns the created `EmailTemplateResponse` object.

---

## 6A. Get Single Email Template by ID

**Short Description**: Retrieves a single active email template by ID for the authenticated user.

- **Method**: `GET`
- **URL**: `/api/v1/email-templates/{template_id}`

### Path Parameters
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `template_id` | `integer` | Yes | ID of the email template |

### Responses
#### `200 OK`
Returns the `EmailTemplateResponse` object.

#### `404 Not Found`
```json
{
  "detail": "Email template not found"
}
```

---

## 7. Update Email Template

**Short Description**: Updates template fields (`name`, `category`, `subject`, `body`, `is_default`). Setting `is_default: true` automatically clears `is_default` on all other templates for the user.

- **Method**: `PUT` or `PATCH`
- **URL**: `/api/v1/email-templates/{template_id}`

### Path Parameters
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `template_id` | `integer` | Yes | ID of the email template |

### Responses
#### `200 OK`
Returns the updated `EmailTemplateResponse`.

#### `404 Not Found`
```json
{
  "detail": "Email template not found"
}
```

---

## 8. Set Active Default Template

**Short Description**: Pins a template as the active default template for bulk outreach composition and unsets the previous default.

- **Method**: `POST`
- **URL**: `/api/v1/email-templates/{template_id}/set-default`

### Responses
#### `200 OK`
Returns the updated `EmailTemplateResponse` with `"is_default": true`.

---

## 9. Duplicate Email Template

**Short Description**: Clones an existing template with `" (Copy)"` appended to its name and `"is_default": false`.

- **Method**: `POST`
- **URL**: `/api/v1/email-templates/{template_id}/duplicate`

### Responses
#### `201 Created`
Returns the newly cloned `EmailTemplateResponse`.

---

## 10. Delete Email Template (Soft Delete)

**Short Description**: Soft-deletes an email template. If the deleted template was the active default, the oldest remaining template is automatically promoted as the new default.

- **Method**: `DELETE`
- **URL**: `/api/v1/email-templates/{template_id}`

### Responses
#### `204 No Content`
Empty response body on success.

#### `404 Not Found`
```json
{
  "detail": "Email template not found"
}
```
