# Contact Persons API Documentation

Base URL: `http://localhost:8000/api/v1/contacts`

Interactive Swagger Docs: `http://localhost:8000/docs`

All endpoints require the Bearer authentication header:
```http
Authorization: Bearer <access_token>
```

---

## Overview
Manages key contact persons working at client companies (`name`, `designation`, `email`, `phone`, `is_primary`, `notes`, `last_contacted_date`). Automatically ensures that each company maintains one designated primary contact.

---

## 1. Add Contact Person

**Short Description**: Registers a new person attached to an existing client company. If `is_primary` is `true`, previously assigned primary contacts for that company are automatically demoted.

- **Method**: `POST`
- **URL**: `/api/v1/contacts`
- **Headers**:
  ```http
  Authorization: Bearer <access_token>
  Content-Type: application/json
  ```
- **Path Parameters**: None
- **Query Parameters**: None

### Request Body
```json
{
  "company_id": 1,
  "name": "Sarah Connor",
  "designation": "VP of Engineering",
  "email": "sarah.connor@acme.com",
  "phone": "+1-555-0199",
  "is_primary": true,
  "notes": "Main decision maker for cloud migration proposal.",
  "last_contacted_date": "2026-11-17"
}
```

| Field | Type | Required | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `company_id` | `integer` | Yes | - | ID of the client company |
| `name` | `string` | Yes | - | Full name of contact person |
| `designation` | `string` | No | `"Contact Person"` | Job title or role |
| `email` | `string (email)`| No | `null` | Work email address |
| `phone` | `string` | No | `null` | Direct phone or mobile number |
| `is_primary` | `boolean` | No | `false` | Whether this is the primary point of contact |
| `notes` | `string` | No | `null` | Additional contact notes |
| `last_contacted_date` | `string (date)`| No | Today's date | Date last contacted |

### Responses

#### `201 Created`
```json
{
  "id": 1,
  "user_id": 1,
  "company_id": 1,
  "company_name": "Acme Innovations Ltd",
  "name": "Sarah Connor",
  "designation": "VP of Engineering",
  "email": "sarah.connor@acme.com",
  "phone": "+1-555-0199",
  "is_primary": true,
  "notes": "Main decision maker for cloud migration proposal.",
  "last_contacted_date": "2026-11-17",
  "created_at": "2026-11-17T13:46:00Z",
  "updated_at": null
}
```

#### `404 Not Found` (Company does not exist)
```json
{
  "detail": "Company not found"
}
```

---

## 2. List Contact Persons

**Short Description**: Retrieves contacts, optionally filtered by `company_id` or searched by name, designation, email, phone, or company name. Primary contacts appear first.

- **Method**: `GET`
- **URL**: `/api/v1/contacts`
- **Headers**:
  ```http
  Authorization: Bearer <access_token>
  ```
- **Path Parameters**: None

### Query Parameters
| Parameter | Type | Required | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `company_id` | `integer` | No | `null` | Filter contacts belonging to a specific company |
| `search` | `string` | No | `null` | Search by name, designation, email, phone, or company name |
| `skip` | `integer` | No | `0` | Pagination offset |
| `limit` | `integer` | No | `100` | Pagination limit |

- **Request Body**: None

### Responses

#### `200 OK`
```json
{
  "total": 1,
  "items": [
    {
      "id": 1,
      "user_id": 1,
      "company_id": 1,
      "company_name": "Acme Innovations Ltd",
      "name": "Sarah Connor",
      "designation": "VP of Engineering",
      "email": "sarah.connor@acme.com",
      "phone": "+1-555-0199",
      "is_primary": true,
      "notes": "Main decision maker",
      "last_contacted_date": "2026-11-17",
      "created_at": "2026-11-17T13:46:00Z",
      "updated_at": null
    }
  ]
}
```

---

## 3. Get Single Contact by ID

**Short Description**: Fetches a single contact person's full information and associated company name.

- **Method**: `GET`
- **URL**: `/api/v1/contacts/{contact_id}`
- **Headers**:
  ```http
  Authorization: Bearer <access_token>
  ```

### Path Parameters
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `contact_id` | `integer` | Yes | ID of the contact person |

- **Query Parameters**: None
- **Request Body**: None

### Responses

#### `200 OK`
```json
{
  "id": 1,
  "user_id": 1,
  "company_id": 1,
  "company_name": "Acme Innovations Ltd",
  "name": "Sarah Connor",
  "designation": "VP of Engineering",
  "email": "sarah.connor@acme.com",
  "phone": "+1-555-0199",
  "is_primary": true,
  "notes": "Main decision maker",
  "last_contacted_date": "2026-11-17",
  "created_at": "2026-11-17T13:46:00Z",
  "updated_at": null
}
```

#### `404 Not Found`
```json
{
  "detail": "Contact person not found"
}
```

---

## 4. Update Contact Person

**Short Description**: Updates contact details or transfers person to another company. Setting `is_primary: true` automatically unsets other primary contacts for that company.

- **Method**: `PUT`
- **URL**: `/api/v1/contacts/{contact_id}`
- **Headers**:
  ```http
  Authorization: Bearer <access_token>
  Content-Type: application/json
  ```

### Path Parameters
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `contact_id` | `integer` | Yes | ID of the contact person to update |

- **Query Parameters**: None

### Request Body *(All fields optional)*
```json
{
  "name": "Sarah Connor",
  "designation": "Chief Technology Officer",
  "email": "sarah.connor@acme.com",
  "phone": "+1-555-0200",
  "is_primary": true,
  "notes": "Promoted to CTO.",
  "last_contacted_date": "2026-11-17"
}
```

### Responses

#### `200 OK`
```json
{
  "id": 1,
  "user_id": 1,
  "company_id": 1,
  "company_name": "Acme Innovations Ltd",
  "name": "Sarah Connor",
  "designation": "Chief Technology Officer",
  "email": "sarah.connor@acme.com",
  "phone": "+1-555-0200",
  "is_primary": true,
  "notes": "Promoted to CTO.",
  "last_contacted_date": "2026-11-17",
  "created_at": "2026-11-17T13:46:00Z",
  "updated_at": "2026-11-17T13:52:00Z"
}
```

#### `404 Not Found`
```json
{
  "detail": "Contact person not found"
}
```

---

## 5. Delete Contact Person (Soft Delete)

**Short Description**: Performs a soft-delete of the contact person record.

- **Method**: `DELETE`
- **URL**: `/api/v1/contacts/{contact_id}`
- **Headers**:
  ```http
  Authorization: Bearer <access_token>
  ```

### Path Parameters
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `contact_id` | `integer` | Yes | ID of the contact person to soft-delete |

- **Query Parameters**: None
- **Request Body**: None

### Responses

#### `200 OK`
```json
{
  "message": "Contact deleted successfully"
}
```

#### `404 Not Found`
```json
{
  "detail": "Contact person not found"
}
```

---

## 6. Download Contact Import Template (`.xlsx`)

**Short Description**: Downloads a formatted Excel workbook (`contacts_import_template.xlsx`) containing standardized headers (`Company Name *`, `Contact Name *`, `Designation / Title`, `Email Address`, `Phone Number`, `Is Primary (Yes/No)`, `Company Industry`, `Company Location`, `Company Website`, `Relationship Status`, `Notes`), one sample row, and an `Instructions` sheet.

- **Method**: `GET`
- **URL**: `/api/v1/contacts/export/template`

### Responses
#### `200 OK`
Binary `.xlsx` file download (`Content-Disposition: attachment; filename="contacts_import_template.xlsx"`).

---

## 7. Export Contacts to Excel (`.xlsx`)

**Short Description**: Exports filtered contact persons and associated company details in the exact import-compatible `.xlsx` layout.

- **Method**: `GET`
- **URL**: `/api/v1/contacts/export/excel`

### Query Parameters
| Parameter | Type | Required | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `company_id` | `integer` | No | `null` | Filter by company ID |
| `search` | `string` | No | `null` | Filter by name, email, phone, designation, or company |
| `has_email` | `string` | No | `"all"` | `"all"`, `"has_email"`, or `"missing_email"` |

---

## 8. Preview Bulk Contact Import (`.xlsx`)

**Short Description**: Parses and validates an uploaded `.xlsx` file without writing to the database. Matches existing companies case-insensitively, marks new companies to auto-create, validates optional emails, and flags duplicate contacts or row errors.

- **Method**: `POST`
- **URL**: `/api/v1/contacts/import/preview`
- **Headers**:
  ```http
  Authorization: Bearer <access_token>
  Content-Type: multipart/form-data
  ```
- **Form Data**: `file` (`.xlsx` workbook)

### Responses
#### `200 OK`
```json
{
  "total_rows": 2,
  "valid_new_count": 1,
  "duplicate_count": 1,
  "error_count": 0,
  "new_companies_count": 1,
  "rows": [
    {
      "row_number": 2,
      "company_name": "Skyline Infrastructure & Builders",
      "contact_name": "Rajesh Sharma",
      "designation": "VP of Procurement",
      "email": "rajesh.sharma@skylinedev.com",
      "phone": "+91-9876543210",
      "is_primary": true,
      "company_industry": "Real Estate & Builders",
      "company_location": "Ahmedabad, India",
      "company_website": "www.skylinedev.com",
      "relationship_status": "prospect",
      "notes": "Key decision maker",
      "company_action": "create_new",
      "status": "valid",
      "status_reason": "Will create new company & contact",
      "matched_contact_id": null
    }
  ]
}
```

---

## 9. Confirm Bulk Contact Import

**Short Description**: Bulk-creates new companies and creates/updates contacts from the validated preview rows using the selected `duplicate_mode` (`"skip"`, `"update"`, or `"create_anyway"`).

- **Method**: `POST`
- **URL**: `/api/v1/contacts/import/confirm`

### Request Body
```json
{
  "duplicate_mode": "skip",
  "rows": [ ... ]
}
```

### Responses
#### `200 OK`
```json
{
  "companies_created": 1,
  "contacts_created": 1,
  "contacts_updated": 0,
  "contacts_skipped": 1,
  "errors_skipped": 0
}
```
