# Decisions

## Approved

| Decision | Rationale |
| --- | --- |
| Build a new FarmDesk codebase with the approved JavaScript, Express, and PostgreSQL stack | Keep development and operations simple within the zero additional development budget. |
| Deliver mobile operations first and defer desktop analytics | Focus Phase 1 on daily entry and basic summaries under mobile and connectivity constraints. |
| Use a modular monolith, stateless REST, and shared PostgreSQL | Share authentication, business logic, and data across both apps while keeping operational and analytical workloads logically separate. |
| Authorize organization and farm access on the backend | A user may belong to multiple farms, so each protected operation needs verified scope. |
| Use version-controlled SQL migrations, parameterized queries, and connection pooling | Keep schema changes reviewable and database access predictable. |
| Budget initial transfer and measure runtime performance | Support affordable Android devices and low-bandwidth use. The thresholds are provisional. |
| Require mobile number and password for farm owners and employees | Use the approved sign-in method for both groups. |
| Require invitations for new owners and disable public self-registration | Control account onboarding. |
| Use secure single-use invitation links and administrator-assisted password recovery | Control onboarding and account recovery. |
| Cap absolute session duration at 30 days | Bound session lifetime from creation. |
| Make worker login accounts optional | Allow worker records without requiring a login. |
| Allow multiple authorized farms and predefined roles with configurable permissions | Support access across farms while keeping role definitions consistent. |
| Maintain zero additional spending and prohibit paid authentication services | Preserve the project budget constraint. |
| Use native npm workspaces with a single root lockfile | Keep dependency installation reproducible without extra monorepo tooling. |
| Use Neon PostgreSQL in Singapore for development | Use managed PostgreSQL within the zero additional development spending constraint. |
| Separate pooled runtime credentials from direct migration credentials | Restrict the application to its data privileges and keep DDL on a direct PostgreSQL session. |

## Product name

FarmHub is the official user-facing product name. Use this capitalization in new interfaces and in user-facing copy. FarmDesk remains a legacy internal technical identifier. Existing identifiers, migration history, and completed decision records are preserved.

## Milestone 5 schema decisions

- Organizations are the tenancy boundary, including for individual farms. A deferred owner-to-membership foreign key protects structural ownership and permits a future atomic transfer.
- Keep tenant role templates and tenant-specific permissions separate from platform administrator assignments. Use scope-compatible grants and organization-aware foreign keys.
- Give the runtime explicit read access under row-level security. Restrict mutations and pre-authentication access until controlled operations are designed.
- Use native PostgreSQL 18 UUIDv7, square metres and configurable display units. Use India, INR and Asia/Kolkata as defaults. Support English and defer parcel tenure and independent labour records.

On November 25, 2026, Milestone 5 was verified on disposable PostgreSQL 18.3 and applied with approval to the Singapore development branch named `production`. The isolated Neon branch run was skipped for this rollout. The post-apply status was three applied and zero pending.

## Proposed

- Adopt the repository layout in [Architecture](ARCHITECTURE.md) as each directory becomes necessary.
- Use one approved operational workflow as the first end-to-end implementation milestone.

### Milestone 6 authentication decisions

- Use built-in asynchronous Argon2id on Node 24.10 or later. Member sessions stay server-side with hashed tokens and absolute expiry.
- Keep controlled database functions under a restricted non-login executor. Use scoped recovery, seven-day invitations, 30-minute reset tokens and one pending reset per user.
- Use exact-origin checks, double-submit CSRF and a bounded single-instance limiter. Multi-instance deploys require coordinated rate limiting.
- Keep bootstrap explicit and separate from HTTP. Administrative invitation and recovery interfaces follow later.

See [Authentication](ARCHITECTURE.md#authentication) and [Database access](DATABASE.md#milestone-6-authentication-access).

On November 25, 2026, migration `0004_authentication_access.sql` was applied with approval to the Singapore development branch named `production` after disposable PostgreSQL verification. The repeat run was a no-op. Live privilege and API checks passed. The operator created the first platform administrator after disposable PostgreSQL tests verified password masking, rollback on audit failure, and concurrent bootstrap protection. Live verification confirmed sign-in, session restoration on refresh, logout, revocation, and corresponding audit events.

## Milestone 7 platform administration

- Keep platform administration in the same mobile app behind its own server-verified authority.
- Represent onboarding with a pending organization and a bound owner invitation. Preserve structural ownership and scope suspension to one tenant.
- Restrict the platform executor to profile and lifecycle operations. Keep farm management, impersonation and platform privilege assignment outside this milestone.
- Preserve scoped assisted recovery, record an operator verification reference, and audit sensitive mutations atomically.

Migration `0005_platform_operations.sql` was applied with approval to the Singapore development branch named `production`. The repeat run was a no-op. Final status was five applied and zero pending.

On November 26, 2026, the operator verified live platform navigation and created the first development organization through the approved interface. The initial invitation had a seven-day lifetime and was accepted by a separate owner. Read-only checks confirmed one active owner membership, zero farms, denied platform access for the owner, an unusable accepted invitation, and audited creation, issuance and acceptance. The operator suspended and reactivated the organization. The recorded suspension reason and ordered audit events were verified, and the same owner had protected access after reactivation. The database check took place after reactivation. Suspended-state denial was proven in isolation. Physical-device native sharing remains pending.

## Milestone 8 organization and farm management

- Give each employee one organization role that applies to all their assigned farms. Store farm access separately from authority. Preserve the structural owner's inherited access and the platform boundary.
- Keep global templates and their organization copies immutable. Custom roles may carry organization and farm permissions. Delegated administrators can manage eligible roles within their own effective permissions and farm assignments. The owner controls delegation of team and role administration.
- Permit tenant profile edits to name and contact email. Protect currency, ownership and lifecycle. Reactivation requires explicit selection of a role and farm assignments.
- Archive farms with explicit confirmation. Preserve assignments and support authorized historical reads. Serialize lifecycle changes with protected writes and restore explicitly.
- Store declared area as nullable square metres at three decimal places, preserving the user's preferred unit. Keep declared area separate from future calculated plot area.
- Bind employee invitations to the proposed role grants, farm assignments and membership revision. Recheck all relevant authority at acceptance. Keep tenant recovery scoped to eligible single-organization staff even when the issuer also has platform authority.
- Return new tenant links only to the authorized issuer in the immediate successful response. Require the explicit application origin for link construction and keep displayed links in UI memory until dismissal or navigation.

### Milestone 8 development migration

On November 26, 2026, the operator approved applying `0006_tenant_management.sql` to the Singapore development branch named `production`. The Neon Console matched the live branch ID and showed a six-hour point-in-time restore window. A pre-apply UTC and WAL position was recorded. The migration runner matched the five existing checksums, applied only `0006`, and applied zero migrations on repeat. The ledger reported six applied and zero pending.

Before and after fingerprints matched for the organization, owner membership, users, platform administrator, sessions, audit events, farms, invitations and reset tokens. The post-apply database had one active organization, its original active owner membership, one active platform administrator, two existing user identities and zero farms. The pooled runtime connected over verified TLS and retained no direct tenant write privileges, sensitive table reads, executor memberships or migration ledger access. RLS was enabled on all 13 scoped tables and allowed the organization row in owner context only. The permissions catalogue remains static and readable. Controlled function ownership, search paths and execution grants matched the intended boundaries.

The local backend and frontend proxy returned health and readiness HTTP 200. Three readiness probes against live Neon took 469, 152 and 154 ms through the local proxy. Anonymous authentication, tenant and platform requests returned HTTP 401.

After private owner sign-in, the browser opened the organization directly and showed zero active farms. The read-only walkthrough covered the blank first-farm form, empty farm list, team, organization settings, roles, invitations, tenant audit and account settings. Refresh preserved the session. Chrome Network measured HTTP 200 for the session check at 469 ms, overview at 293–301 ms, farm list at 314 ms, team at 306 ms, roles at 314 ms, invitations at 325 ms and audit at 315 ms. Organization profile samples ranged from 297 to 649 ms. These browser timings include the local proxy and the Neon round trips. The live platform-isolation check used restricted runtime RLS context. An authenticated platform browser walkthrough remains unverified. The post-walkthrough comparison matched all tenant record fingerprints. Subsequent authentication events comprised two owner sign-ins and one platform logout.

### Milestone 8 guided acceptance

The operator created the first development farm through the mobile interface on November 26, 2026. The active farm belongs to the original active organization and has one creation audit event attributed to its owner. The canonical declared area is 62200.183 m² with acres as its preferred display unit. The displayed reverse conversion was approximately 15.369999948 acres. The operator's entered values were preserved. Optional locality, district and region were populated. The live row has a creation request ID and the tenant-scoped uniqueness constraint is validated. Duplicate replay was exercised on the disposable database. There was no live replay.

The signed-in owner opened the new farm automatically, refreshed on its detail page, returned to the organization overview and reached administration from the farm. A visit to the application root entered the sole active farm directly. Browser Network samples were HTTP 200. The session check took 150–466 ms, farm detail 295–313 ms, organization profile 287–603 ms and overview 294 ms. These are individual local-browser requests through the development proxy to Neon.

The existing assignable organization member role lacks farm profile access. The legacy farm-scope templates are clone sources and cannot be assigned directly. Guided farm-access employee onboarding awaits approval for a minimally scoped organization role and separate confirmation before issuing an invitation. The private platform browser check awaits the operator's separate platform session. Physical-phone testing remains pending because this checkout has no `dev:lan` script.

The final acceptance checks at this stage found six applied migrations, no pending migrations, one farm, no employee invitations or memberships, and no recovery tokens. Restricted runtime checks passed and 13 scoped relations have RLS enabled. Health and readiness were HTTP 200. The production build and whitespace check passed. The npm audit reported zero known dependency vulnerabilities. The changed-file and local-log scan found no credential or raw-token patterns.

### Land-area presentation and private Wi-Fi startup

Land-area summaries now share a two-decimal formatter with digit grouping. Arudhra Farms' canonical 62200.183 m² formats as 15.37 acres. A positive value below the displayed precision is shown with a less-than threshold. Editing uses a separate decimal value and sends no area change for an untouched field. Unit tests and an isolated Chrome test confirmed the 15.37-acre display and unchanged-edit database round trip. No migration or live farm update was needed.

The Windows startup supervisor starts both processes and supports local and private Wi-Fi modes. Host-side checks passed for both modes, including the proxied Neon readiness endpoint, exact Origin, CSRF and Host validation, and loopback-only API access. Both frontend and API test listeners closed after Ctrl+C. The production HTTPS requirement is unchanged. Physical-device verification awaits operator confirmation.

The platform-only account opened platform administration in a separate Chrome Incognito session. A direct navigation to the Arudhra Farms operational route returned the tenant-denial screen. The owner-side platform denial remains verified in isolation and awaits a signed-in live owner browser check.

Read-only Neon checks found one already accepted employee invitation issued with Organization member. Its validity interval was 604800 seconds, its accepted identity matched the intended number, and it nominated one farm. The relevant issuance and acceptance audit events were present. The employee's organization membership and farm assignment are now inactive, with a deactivation audit record. No additional invitation was issued during this work. The approved Farm Viewer role awaits a private owner session, and employee access changes require confirmation.

A later read-only check found the same employee membership and sole Arudhra Farms assignment active again. The audit trail contains one reactivation event and preserves the deactivation and accepted invitation history. The owner browser created exactly one approved Farm Viewer role with only `farm.profile.read`. The operator saved the replacement on the existing active membership. Neon confirmed the preserved employee identity, original owner and administrator, and Arudhra Farms as the sole active assignment. The role creation, role assignment and farm assignment audit events were present. User, invitation and reset-token counts stayed the same. The live owner browser received `FORBIDDEN` from the platform overview API. The operator confirmed that their physical phone reached FarmHub over private Wi-Fi, signed in successfully, and remained signed in after refreshing.

The employee signed in privately in a separate browser session. FarmHub opened Arudhra Farms directly and preserved the session after refresh. The farm profile showed 15.37 acres and the edit route stayed read-only. The organization overview, team, roles, invitations, and platform overview GET requests returned `FORBIDDEN`. The password recovery page denied access. No write-denial probes were submitted against the live database. Final Neon status remained six applied migrations, no pending migrations, one active organization, one farm, and one Farm Viewer role. The canonical area remained 62200.183 m².

### Milestone 8 closure

On November 26, 2026, the operator approved closure after functional acceptance passed. Migration `0006` succeeded on the live Singapore Neon development branch. Arudhra Farms was registered under the original owner, and its canonical 62200.183 m² remained intact while summary formatting was corrected to 15.37 acres. The existing employee membership was reactivated and assigned to Arudhra Farms only. It now uses the custom Farm Viewer role with only Read farm profile. Authenticated employee access and refresh, owner denial from platform administration, and platform-only denial from the tenant workspace passed. The operator confirmed sign-in and refresh on a physical phone over private Wi-Fi. Windows `npm run dev` and `npm run dev:lan` passed host-side startup, proxy and shutdown verification.

### Remaining technical debt

- Production-scale load testing for 1,000 farms.
- Statistically meaningful API latency benchmarks. Existing measurements are individual browser and local fixture samples.
- Platform administrator MFA.
- Coordinated rate limiting for multi-instance deployment.
- Automated database backups and restoration testing.
- Native sharing on supported physical devices.
- Live mutation-denial testing for employee access. The employee browser acceptance used read-only probes.
- Production deployment and security hardening.

## Unresolved

- Phase 1 workflows, required summaries, entities, roles, and membership rules.
- Platform administrator break-glass procedure and the operations and scope of future administration interfaces.
- Handling of changed or recycled numbers and the organization-specific evidence required for assisted recovery.
- Audit access and retention, session cleanup and deployment-wide rate limiting.
- Offline scope, retry behavior, and conflict handling.
- Ownership transfer approval, delegated permission assignment, future financial precision, data retention, and recovery objectives.
- Colors and navigation.
- Future production database and hosting within budget, including backup retention, recovery objectives and restore testing.
