# Academic HTTP endpoints

All routes are read-only and use the existing server bearer key. Responses use the SIS data or error envelope. Member routes return academic data only for the requested active SIS member. Balamandian-API supplies that ID from the authenticated application session. Missing or inactive members return 404. Malformed IDs return 400. Successful responses use Cache-Control no-store.

| Route | Data |
| --- | --- |
| GET /api/v1/academics/semesters | Up to 100 terms with usable dates, latest starts first. Semester IDs and academic years are numbers. |
| GET /api/v1/members/:userId/academics/results | Up to 10,000 completed and failed enrollments, including raw grades and numeric course credits. An active non-student returns studentRecord false. A student with no results returns an empty grade list. |
| GET /api/v1/members/:userId/academics/semesters/:semesterId/snapshot | The requested term, the member's actual enrollment and academic state, and term-wide course offerings. An active non-student receives unknown registration and a null actual timetable. |

Each SIS section is one registration choice. Its weekly meetings travel together. Choices with no seats or no coherent timetable are excluded from planning bundles. A full section remains visible in its enrolled student's actual timetable, and an unknown timetable is returned as null. A term without known offerings or with available sections missing usable timetable data reports offerings.complete false. Offerings are identical for different members of the same term. Snapshots that cannot fit the client bounds return an unavailable error. The endpoints keep the whole response within the client's 4 MiB byte limit.

Eligibility checks the member's academic status, active study plans, recorded completions and unresolved courses, prerequisites, corequisites, registration holds and available sections. The model uses recorded prerequisite and corequisite links, with an empty array when there are no recorded links of that kind. Section meetings provide weekly Beirut-local wall times. Travel time, irregular dates and simultaneous registration through proposals are outside the contract. SIS has no authoritative required-credit totals or registration-window fields. Progress and both registration dates are therefore null. Raw grades remain available for the app's existing numeric-enrollment calculation.

## Scheduler operator configuration

Refresh semesters in Balamandian-API and use the SIS term ID. An authorized app operator can apply a verified registration window through the existing command from the Balamandian-API checkout.

```powershell
node --env-file-if-exists=.env dist/scripts/tools-admin.js semester-config <verified-semester.json>
```

Pass the actual file path in place of the placeholder. The operator session is supplied via TOOLS_ADMIN_SESSION_TOKEN and must be authorized through TOOLS_SUPER_ADMIN_IDS. The JSON uses the SIS semester ID as a string and supplies label, phase, registrationOpensAt, registrationClosesAt, source and version. Use verified opening and closing instants with explicit offsets. Change the version when configuration changes. SIS's null registration fields preserve the trusted application values on refresh. Planning is enabled only for an unregistered student in a current or upcoming semester while the configured window is open and the academic data is fresh.

## Focused verification

Set SIS_ACADEMICS_TEST_URL to a local PostgreSQL database with the Expo seed. To include the Balamandian-API HTTP adapter and scheduling consumer, set BALAMANDIAN_API_DIST to the existing compiled dist directory. From the SIS-API checkout run:

```powershell
node --test test/academics.integration.test.js
```
