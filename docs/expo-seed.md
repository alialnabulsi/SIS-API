# SIS Expo seeder

The seeder targets the mock SIS database for the Balamandian Senior Project Expo. It uses Fall 2026 as the demonstration term, includes four earlier fall/spring terms for history, and adds Spring 2027 offerings for planning. The dates come from the University of Balamand student calendars. Existing usable SIS semester dates take precedence. Three curriculum subsets use the existing CS and Mathematics catalog bootstrap and the published Business Administration catalog. Classes, rooms, assignments, schedules, grades, holds and identities are synthetic. [University academic calendars](https://balamand.edu.lb/CurrentStudents/Pages/AcademicCalendar.aspx) · [University undergraduate catalogues](https://balamand.edu.lb/CurrentStudents/Pages/Catalogue.aspx)

| SIS role | Trial | Background | Public reservation |
| --- | ---: | ---: | ---: |
| student | 150 | 50 | 150 |
| instructor | 5 | 15 | 0 |
| advisor | 3 | 5 | 0 |
| staff | 3 | 5 | 0 |
| academic_admin | 3 | 5 | 0 |
| registrar_admin | 3 | 5 | 0 |
| system_admin | 3 | 5 | 0 |
| Total | 170 | 90 | 150 |

Trial instructors, advisors and staff are for manual demonstration. Administrative-role credentials are restricted to the operator. The existing SIS service provides credential verification, member retrieval and catalog reads. SIS roles carry no database credentials or Balamandian application-admin grants. A later application provisioning run can use the member manifest to create matching verified, active accounts and enroll exactly the eligible subset in the reservation pool. Synthetic email uses the reserved expo.example.invalid domain. The provisioning flow must set verified status directly in its own database without sending OTP mail.

## Academic coverage

The seed covers two campuses, two faculties, three departments, three bachelor programs, 56 courses, 58 program-course links, 53 prerequisite/corequisite links, six semesters, 12 rooms, 230 sections, 449 meetings, 217 finals and 1,976 enrollments. Its 1,326 graded history rows include seven failures. All 200 students have a program and an advisor. The 20 instructors have assigned sections. The four background registration holds cover open and released states.

The existing identity and catalog routes feed sign-in, member/profile display, academic spaces and course discovery. The seeded tables also supply data for grade and credit import, registered timetables, offering bundles and study-plan eligibility once the SIS academic HTTP handoff is available. This checkout lacks GET /api/v1/academics/semesters, GET /api/v1/members/:userId/academics/results and GET /api/v1/members/:userId/academics/semesters/:semesterId/snapshot. Balamandian-API's GPA import and Scheduler depend on those routes. This checkout and its neighboring app backend have no separately implemented live AI SIS tool. The SIS schema has no authoritative registration-window or official GPA/standing fields. Scheduler planning still needs the app's trusted registration configuration. The curated study plans represent selected courses and expressible dependencies. They omit prerequisite alternatives and institution-wide entrance requirements absent from the seed model.

## Configuration and execution

From SIS-API, install the locked dependencies with npm ci. Use the existing PostgreSQL schema and its table owner or equivalent maintenance permissions, including SELECT, INSERT, sequence usage and the permissions needed by the catalog seed's table locks. The command uses the normal DATABASE_URL or DB_* and SSL settings. The connected database name must match EXPO_SEED_CONFIRM. Set two independent 32-byte base64url secrets, EXPO_SEED_MEMBER_KEY and EXPO_SEED_OPERATOR_KEY, from the operator's secret store. Keep both across reruns. The keys are specific to this Expo target. Use EXPO_SEED_OUTPUT to select a separate simple directory name for each target. The default is expo-2026.

For the approved hosted Expo SIS target, run the following in PowerShell. Use the target's database URL and its expected exact database name. The URL should allow the application's SSL settings to apply.

```powershell
Set-Location 'C:\Users\user\Desktop\Projects\SIS-API'
$env:DATABASE_URL = [System.Net.NetworkCredential]::new('', (Read-Host 'Expo SIS database URL' -AsSecureString)).Password
$env:DB_SSL = 'true'
$env:DB_SSL_REJECT_UNAUTHORIZED = 'true'
$env:EXPO_SEED_CONFIRM = Read-Host 'Exact Expo SIS database name'
$env:EXPO_SEED_MEMBER_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'Expo member seed key' -AsSecureString)).Password
$env:EXPO_SEED_OPERATOR_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'Expo operator seed key' -AsSecureString)).Password
$env:EXPO_SEED_OUTPUT = 'expo-2026'
npm run seed:expo -- --dry-run
if ($LASTEXITCODE -ne 0) { throw 'Expo dry run failed' }
npm run seed:expo -- --apply
if ($LASTEXITCODE -ne 0) { throw 'Expo apply failed' }
```

Dry run checks collisions, constraints, enrollment consistency, scheduling and manifest compatibility inside a transaction that rolls back. It creates no manifests. PostgreSQL sequences can advance on rollback, so generated IDs in a later apply can differ. The dry run also acquires the same transaction locks as apply. Apply inserts missing rows and checks existing identities using bcrypt and the expected roles. When existing data conflicts, the seed stops with the table or check that failed. The catalog bootstrap reuses matching reference rows. If an existing prerequisite or term makes the Expo data inconsistent, review the collision before retrying.

After apply succeeds, pass the encrypted member file and its derived manifest key to the trusted application provisioner. A failed publication after commit can be retried with the same keys, database and output directory. The two encrypted files are staged before commit and published individually after commit as exclusive hard links on the same filesystem. Keep existing manifests in place on reruns. Only an operator with the operator key can open the operator file.

## Manifest contract

The Git-ignored files are .expo-private/expo-2026/identities.json (236 member accounts) and .expo-private/expo-2026/operator-identities.json (24 administrative accounts). Each file is UTF-8 JSON with this envelope.

```ts
type Envelope = {
  version: 1;
  seed: 'balamandian-expo-v1';
  audience: 'member' | 'operator';
  cipher: 'aes-256-gcm';
  nonce: string;       // base64url, 12 bytes
  tag: string;         // base64url, 16 bytes
  ciphertext: string;  // base64url
};
```

The AES-256-GCM key is the raw HMAC-SHA256 digest using the matching base64url-decoded root key and the UTF-8 message balamandian-expo-v1/manifest/<audience>. The additional authenticated data is UTF-8 balamandian-expo-v1/<audience>/1. The provisioner only needs the derived member manifest key. The repository reference decoder is decryptManifest in scripts/expo/manifest.js. Its inputs are the parsed envelope, the 32-byte key and the expected audience.

After authenticated decryption, the UTF-8 JSON has this shape.

```ts
type Manifest = {
  version: 1;
  seed: 'balamandian-expo-v1';
  audience: 'member' | 'operator';
  database: string;
  accounts: {
    seedId: string;
    sisId: string;
    firstName: string;
    lastName: string;
    email: string;
    roles: string[];
    classification: 'trial' | 'background';
    publicReservationEligible: boolean;
    operatorOnly: boolean;
    password: string;
    academic: null | {
      campusId: number;
      campusCode: string;
      facultyId: number;
      facultyCode: string;
      departmentId: number;
      departmentCode: string;
      programId?: number;
      programCode?: string;
      admissionYear?: number;
      advisorSisId?: string;
    };
  }[];
};
```

sisId maps to the application account's sis_user_id. email is the institutional identity email. The student academic object adds program and advisor identifiers. An instructor or advisor's campus identifies their Expo assignment. Staff and administrative accounts have a null academic object. The application provisioner can use the stable seedId and identity fields to recognize existing matching accounts and publicReservationEligible to select public demo reservations. Keep plaintext credentials in memory during provisioning. The scripts never log them.
