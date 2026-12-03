# SIS HTTP API

These routes use the `/api/v1` prefix and require the server-side `Authorization: Bearer <SIS_SERVICE_API_KEY>` header. The examples use fictional member data.

### POST `/auth/verify`

Verifies an active university member's SIS credentials. The `identifier` may be an SIS user ID or official email address; email lookup is case-insensitive. Successful verification also updates the member's `last_login_at` value.

#### Request

```http
POST /api/v1/auth/verify HTTP/1.1
Host: localhost:5000
Authorization: Bearer <SIS_SERVICE_API_KEY>
Content-Type: application/json
```

```json
{
  "identifier": "EXAMPLE01",
  "password": "member-sis-password"
}
```

For email login, supply the official email as the identifier, for example `"identifier": "dev.student@example.invalid"`.

#### Successful response — `200 OK`

```json
{
  "data": {
    "userId": "EXAMPLE01",
    "email": "dev.student@example.invalid",
    "firstName": "Dev",
    "lastName": "Student",
    "roles": ["student"],
    "student": {
      "academicStatus": "active",
      "admissionYear": 2026,
      "primaryCampus": { "id": 2, "code": "DEVTEST", "name": "Development Test Campus" },
      "programs": [
        {
          "id": 2,
          "code": "DEV-BS",
          "name": "Development Test Bachelor Program",
          "degreeLevel": "bachelor",
          "status": "active",
          "declaredOn": "2026-08-31T21:00:00.000Z",
          "department": {
            "id": 2,
            "code": "DEVTEST",
            "name": "Development Test Department",
            "faculty": { "id": 2, "code": "DEVTEST", "name": "Development Test Faculty" }
          }
        }
      ]
    },
    "instructor": null,
    "advisor": null
  }
}
```

The response may contain any assigned institutional roles: `student`, `instructor`, `advisor`, `staff`, `academic_admin`, `registrar_admin`, or `system_admin`. Inapplicable profile objects are `null`; a student with no associated programs receives an empty `programs` array. Account status is deliberately omitted from this authentication response.

Credential failures—including an unknown identifier, wrong password, inactive account, or suspended account—return the same `401 INVALID_CREDENTIALS` response to limit account discovery.

### GET `/members/:userId`

Returns the named member's identity, account status, institutional roles, and applicable student, instructor, or advisor profile. This endpoint does not verify the member's password.

#### Path parameter

`userId` is a 1–20 character SIS user ID containing letters, digits, periods, underscores, or hyphens; its first character must be alphanumeric.

#### Request

```bash
curl --request GET \
  --url http://localhost:5000/api/v1/members/EXAMPLE02 \
  --header "Authorization: Bearer <SIS_SERVICE_API_KEY>"
```

#### Successful response — `200 OK`

```json
{
  "data": {
    "userId": "EXAMPLE02",
    "email": "dev.multirole@example.invalid",
    "firstName": "Dev",
    "lastName": "MultiRole",
    "roles": ["academic_admin", "advisor", "instructor"],
    "student": null,
    "instructor": {
      "hireDate": "2026-01-14T22:00:00.000Z",
      "department": {
        "id": 2,
        "code": "DEVTEST",
        "name": "Development Test Department",
        "faculty": { "id": 2, "code": "DEVTEST", "name": "Development Test Faculty" }
      }
    },
    "advisor": {
      "department": {
        "id": 2,
        "code": "DEVTEST",
        "name": "Development Test Department",
        "faculty": { "id": 2, "code": "DEVTEST", "name": "Development Test Faculty" }
      }
    },
    "accountStatus": "active"
  }
}
```

Student profiles include the primary campus and zero or more programs. Each program includes its department and faculty. Instructor and advisor profiles include their department and faculty. Members may hold multiple roles simultaneously.

### Error response shape

```json
{
  "error": {
    "code": "INVALID_CREDENTIALS",
    "message": "Invalid SIS credentials."
  }
}
```

Validation errors may also include a `details` array.

### Academic endpoints

The catalog routes GET /api/v1/catalog/departments and GET /api/v1/catalog/courses return a {data:{items,next}} envelope with at most 80 items. Pass the previous next cursor as after. Departments carry id, code, name and faculty. Courses carry code, name and departmentIds.

The service-authenticated academic routes expose semesters, raw student grades and owner-scoped Scheduler snapshots. See the [academic HTTP endpoints and Scheduler configuration](academic-endpoints.md).

## Error Handling

| HTTP status | Error code | When returned |
| --- | --- | --- |
| `400` | `VALIDATION_ERROR` | Invalid request body, unknown request fields, or malformed SIS user ID |
| `400` | `INVALID_JSON` | Request body is not valid JSON |
| `401` | `SERVICE_UNAUTHORIZED` | Missing or invalid bearer service credential |
| `401` | `INVALID_CREDENTIALS` | Unknown member, wrong password, invalid hash, or non-active account during verification |
| `404` | `MEMBER_NOT_FOUND` | No member exists for the requested user ID |
| `404` | `ROUTE_NOT_FOUND` | No route matches the request |
| `413` | `PAYLOAD_TOO_LARGE` | JSON body exceeds the 16 KiB limit |
| `429` | `AUTH_RATE_LIMITED` | Too many verification attempts for the IP and normalized identifier |
| `500` | `INTERNAL_ERROR` | Unexpected server error; internal details are not exposed |

Rate-limited responses include a `Retry-After` header. Successful endpoint responses include `Cache-Control: no-store`.
