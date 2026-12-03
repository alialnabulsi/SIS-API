# Balamandian SIS API

SIS-API is the independent institutional service for the Balamandian senior project. It uses Node.js, Express 5 and PostgreSQL to verify institutional credentials and return member identity, academic catalog and academic records over a service-authenticated HTTP interface. The project database models institutional data. Its catalog is curated from published material and the Expo cohort, grades and timetable records are synthetic.

[Institutional architecture](docs/architecture/README.md) · [Academic endpoint contract](docs/academic-endpoints.md) · [Provisioning](docs/expo-seed.md)

## Responsibilities and endpoints

SIS owns institutional credential verification, member identities and academic records in its own PostgreSQL database. Balamandian-API owns application accounts, user sessions, social content and personal data in a separate database. Balamandian-API calls SIS with a backend-only bearer key and derives identity from verified records. Android and the Expo website use Balamandian-API.

| Method and path | Purpose |
| --- | --- |
| `POST /api/v1/auth/verify` | Validate institutional credentials against the stored bcrypt hash and active-member policy. |
| `GET /api/v1/members/:userId` | Read a member’s identity, roles and available academic affiliation. |
| `GET /api/v1/catalog/departments` and `/api/v1/catalog/courses` | Read a page of curated departments or courses, using the optional `after` cursor. |
| `GET /api/v1/academics/semesters` | Read supported semester metadata. |
| `GET /api/v1/members/:userId/academics/results` | Read member-specific grades and counted credits for supported records. |
| `GET /api/v1/members/:userId/academics/semesters/:semesterId/snapshot` | Read the member’s academic state and scheduled classes alongside shared term offerings. |

Data endpoints require `Authorization: Bearer <SIS_SERVICE_API_KEY>`. Use [the HTTP API reference](docs/http-api.md) for payloads and errors. Startup checks database connectivity before listening. The service has no dedicated HTTP health endpoint.

## Local setup

Use Node.js 24, npm and PostgreSQL. Create an empty local database. Copy [the environment template](.env.example) to an ignored `.env` and set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` and a private generated `SIS_SERVICE_API_KEY`. `DATABASE_URL` may replace the individual connection values. Use `DB_SSL` and `DB_SSL_REJECT_UNAUTHORIZED` as required by your database. `DB_POOL_MAX` and `DB_CONNECTION_TIMEOUT_MS` are optional.

```sh
npm ci
psql -h 127.0.0.1 -U <local_schema_owner> -d <local_sis_database> -v ON_ERROR_STOP=1 -f database/migrations/001_initial_schema.sql
npm run db:check
npm start
```

Replace angle-bracket placeholders before running the command. `npm run dev` starts Node in watch mode. `npm test` runs mocked HTTP and unit tests, with the database-dependent academic suite gated by an explicitly isolated fixture. [Academic verification](docs/academic-endpoints.md#focused-verification)

## Repository layout

| Path | Responsibility |
| --- | --- |
| [src/modules/](src/modules/) | Identity, member, catalog and academic HTTP modules. |
| [src/config/](src/config/) and [src/shared/](src/shared/) | Connection pooling, service authentication and error handling. |
| [database/](database/) | Initial schema and versioned University of Balamand catalog SQL. |
| [scripts/](scripts/) | Database connectivity check, guarded development provisioning and Expo seed/manifest tools. |
| [docs/](docs/) and [test/](test/) | API contracts, architecture, operations and regression verification. |

## Deployment and provisioning

The Render deployment uses `npm ci` and `npm start` with private database and service credentials. Initialize a new SIS database separately. Apply the reviewed catalog SQL only as a controlled operator action. The Expo provisioning workflow uses `npm run seed:expo` to create synthetic identities and academic records and to write encrypted handoff manifests for authorized operators. [Operations and catalog rollout](docs/operations.md) · [Expo provisioning contract](docs/expo-seed.md)

Academic coverage is limited to data provisioned in SIS. Registration windows and study-plan coverage can be incomplete. SIS supplies input records for the app, which computes GPA estimates and prepares schedule drafts.

## Related repositories

[Balamandian Application API](https://github.com/alialnabulsi/Balamandian-API) · [Balamandian Android App](https://github.com/alialnabulsi/Balamandian) · [Balamandian Expo Website](https://github.com/mohamadAbouNaasse-cs/Balamandian-Webpage)
