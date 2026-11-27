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

## Milestone 9 mobile design system and navigation

Keep the operations workspace light and centered at mobile width. Put the current farm first on Home and use Home, Operations, Add, Records and More for navigation. Compose sections from current capabilities. Keep future modules hidden and keep Add visible but disabled when there are no available entry actions. Put farm switching under More and always open Home after a switch. Use full-screen forms and modal sheets where appropriate, with an optional repeat-entry path for suitable forms. Organization and platform administration retain their separate navigation and authorization.

Seven frontend tests and the disposable PostgreSQL authentication and authorization regression suite passed. Chrome fixtures covered navigation history, refreshing, guarded forms, validation failure, switching with a delayed response, viewer restrictions, archive, revocation, suspension, session expiry, and platform and organization selection. Emulated widths were 320, 360, 390, 430, 768 and 1200 px, with a landscape and increased text-size probe. A fixture-only action exercised modal focus, Escape and Back dismissal, and Save and Add Another. Selected palette combinations passed the contrast calculation. A full assistive-technology or WCAG audit has not been performed.

Read-only Neon checks confirmed six migrations applied and zero pending, unchanged tenant records, scoped runtime grants, and RLS enforcement. Live owner and Farm Viewer browser sessions showed Arudhra Farms and 15.37 acres with disabled Add. Owner administration was reachable, and the viewer profile was read-only with no organization administration action. The viewer's platform request was denied. Platform-only sign-in and isolation were exercised on disposable PostgreSQL. Host-side Windows local and LAN checks passed.

The operator confirmed all 13 checks on a physical Android phone. Login and session refresh, farm name and area display, font size and outdoor readability, bottom navigation and touch comfort, disabled Add, Operations and Records, the More menu and farm profile, organization administration, account settings, Android back navigation, keyboard behavior, absence of horizontal overflow, and logout all passed.

### FarmDesk reference for the first release

Use the original FarmDesk application as the functional and usability reference and pursue essential daily workflow parity as the proposed first usable FarmHub release objective. Favor large two-column cards, tinted module icons, and Attendance, Payments, Sales and Expenses as primary daily actions. Include Schedule Task and Log Crop Health as important shortcuts when implemented. Plan seven- and thirty-day upcoming-task filters, Present/Half Day/Absent attendance, previous and next day navigation with Today, and Done, Skip and Postpone/Edit task actions. Prefer contextual fields, native dates, minimal typing and consistent Save controls. Use the tagline **Made by a Farmer, For Farmers**.

Milestone 9 adds reusable card, choice and date patterns while retaining the twelve approved decisions and the current milestone sequence. The existing FarmHub architecture remains the implementation foundation. Agricultural business modules and their records remain deferred.

### Milestone 9 final verification

On November 26, 2026, the operator formally accepted Milestone 9 with the verification limitations and outstanding technical debt recorded below. Closure preserves all twelve approved design decisions, the FarmDesk usability principles, and the existing milestone order.

The final checkout passed all eight repository tests, the mobile production build, and Git whitespace checks. The npm audit reported zero known vulnerabilities. A pattern scan of changed files, generated frontend assets, and sampled local logs found no database credentials, private keys, GitHub tokens, or raw session, CSRF, invitation, and reset tokens. The local environment files and build output are ignored. Applied migrations, dependency manifests, the lockfile, and the development launcher match the Milestone 8 checkpoint. The build retains its two existing Lucide module-directive warnings.

The disposable Chrome and PostgreSQL rerun passed navigation and history, refresh, owner and permission-based viewer access, archived-farm behavior, assignment revocation, organization suspension, platform isolation, and multiple organization and workspace selection. A switch during a delayed farm request opened Home and the prior response did not overwrite the selected farm. The farm form retained values after validation failure and guarded unsaved edits. The separate fixture passed enabled Add, modal focus and restoration, Escape and Back dismissal, and repeat entry with contextual defaults and separate submission identities. Responsive checks covered 320, 360, 390, 430, 768 and 1200 px, centered desktop layout, and a landscape probe with increased text size. The operator's 13 physical-phone results above apply to the live workflow.

The existing HTTP suite passed against a fresh disposable PostgreSQL cluster running migrations 0001–0006. It covered Origin and CSRF, invitation issuance and acceptance, recovery expiry and replay rejection, session revocation, tenant and platform authorization, runtime privilege restrictions, and token redaction in sampled logs and audit records. Session expiry passed in Chrome. Browser invitation and password recovery flows were not separately rerun during final verification.

The live read-only runner matched all six checked-in migration checksums and found zero pending migrations. Neon showed one active organization, one active owner, one active platform administrator, one active farm, and the active Farm Viewer membership with only `farm.profile.read` and Arudhra Farms as its sole active assignment. Arudhra Farms retains 62,200.183 m² and the acre display preference. The restricted runtime role remained functional with no owner, elevated role, schema creation or RLS bypass privileges. Thirteen relations have RLS enabled and an unscoped runtime query saw zero farms. Health and readiness each returned HTTP 200 and anonymous session lookup returned HTTP 401. This rerun used read-only queries and did not perform live mutations.

The final initial assets total 80,552 gzip bytes against the 78,042-byte baseline. The authenticated farm path requests the entry assets, farm workspace and shared farm form chunk, totaling 87,818 gzip bytes with HTML. The architecture notes retain the individual measurements.

Windows local and LAN startup and physical LAN access passed earlier. With Wi-Fi and a virtual adapter present, the final check reproduced the launcher requiring `FARMDESK_LAN_HOST`. Automatic adapter preference remains pending. Full assistive-technology and WCAG testing, dedicated reduced-motion and safe-area device checks, and exhaustive long-label, long-name and large-number layout testing remain open. Native sharing and other secure-context APIs remain subject to LAN HTTP browser restrictions. The Milestone 8 release-readiness debt above remains open, including scale and latency benchmarks, platform MFA, coordinated rate limiting, backups and restores, native sharing, live employee mutation-denial testing, and production hardening and deployment.

## Unresolved

- Phase 1 workflows, required summaries, entities, roles, and membership rules.
- Platform administrator break-glass procedure and the operations and scope of future administration interfaces.
- Handling of changed or recycled numbers and the organization-specific evidence required for assisted recovery.
- Audit access and retention, session cleanup and deployment-wide rate limiting.
- Offline scope, retry behavior, and conflict handling.
- Ownership transfer approval, delegated permission assignment, future financial precision, data retention, and recovery objectives.
- Colors and navigation.
- Future production database and hosting within budget, including backup retention, recovery objectives and restore testing.

## Development infrastructure upgrade before Milestone 10

Keep local and private LAN development on Vite with hot reload. Use Windows driver and interface metadata to rank physical adapters, with a validated manual override for ties or unavailable metadata. For remote testing, serve a temporary production frontend build over a single-email protected Cloudflare Quick Tunnel. The existing Express API and FarmHub sign-in remain authoritative. Require the executable's advertised email-protection support and a protected connection announcement before opening the loopback preview. Keep the API and preview on loopback, pin the exact generated HTTPS origin, and preserve the runtime database boundary. The upgrade is separate from the product milestones.

Windows verification on November 26, 2026 started both development commands, observed Vite hot reload, saw exact Host and Origin checks reject invalid requests, and confirmed API liveness and proxied database readiness. LAN automatically selected the physical Wi-Fi adapter while Hyper-V was present. Isolated Windows console checks confirmed Ctrl+C closed both listeners in each mode. The official portable cloudflared 2026.11.2 executable matched the release checksum and advertised the required flag. Tunnel startup stopped at missing private email configuration. Genuine Cloudflare access, authenticated role denial through the tunnel, and Android acceptance remain pending at the operator's request.

Read-only Neon checks confirmed six applied migrations with matching checksums and zero pending, the active owner and platform administrator, and the Farm Viewer with only farm.profile.read for Arudhra Farms. The farm remained active at 62,200.183 square metres. The restricted runtime saw no farms without tenant context and could not directly read the session table. The production build reproduced 80,552 initial gzip bytes and 87,818 bytes for the authenticated farm asset set.

## Milestone 10 basic field management

Deliver essential operational functionality first. Use the existing farm shell and one field table with declared area, tenure and notes. Reuse exact area conversion, with an informational reconciliation warning and the declared farm area left under manual control. Restore shares the archive permission. Deletion requires an archived field, explicit confirmation, a current revision, delete permission and absence of restrictive references. Preserve the field identity in the audit stream after deletion.

Mapping, geospatial capture, detailed land attributes, lease agreements, subdivisions, crop management and advanced reporting remain deferred enhancements. No new packages or paid software are required.

Disposable PostgreSQL 17.10 used a fixture-only UUID compatibility function for earlier migrations. Database checks exercised exact units, summary totals, field lifecycle, restrictive references, authorization, RLS and retained audit events. The local Express fixture passed authentication, CSRF and concurrent lifecycle checks. Headless Chrome verified field entry, validation retention, unsaved changes, repeat entry and lifecycle at 360 px and 1,024 px.

On November 27, 2026, migration `0007` applied with approval to Singapore Neon development on PostgreSQL 18.7. Seven applied checksums matched and zero migrations were pending. Before-and-after snapshots matched for existing tenant records, memberships, roles and grants. Forced RLS, controlled runtime access, five new permissions and an empty field table were verified. The approved npm audit reported zero vulnerabilities.

The operator confirmed all three physical Android navigation checks passed and approved formal closure on November 27, 2026. All master data belongs under More → Masters, with Add field inside Fields. The central + menu is reserved for daily entries. The final navigation change passed all 19 repository tests and the mobile production build. Closure verification confirmed seven applied migrations and zero pending. Cloudflare troubleshooting and advanced field enhancements remain deferred.

## Milestone 11 basic crop management

Share crop masters across an organization and scope cultivation to the assigned farm. Allow intercropping and warn on combined active area over the field declaration. Close cultivation using the farm's local date. Preserve field and crop links in history. Historical edits retain those links. Only an explicitly confirmed correction with delete permission and no restrictive references can permanently remove cultivation.

Disposable PostgreSQL 17.10 with a fixture-only UUID shim passed 48 API checks and the field archive race test. Headless Chrome passed at 360 px and 1,024 px, 21 repository tests passed, and the npm audit found zero vulnerabilities. Migration `0008` applied on Neon PostgreSQL 18.7 under standing approval. All eight checksums matched, zero were pending, existing records and grants matched, and the new tables were empty. Android acceptance remains pending.

Before closure, the unified Add Crop form superseded separate crop master maintenance. Name reuse and inline field creation are atomic with the crop save and retain current grants. Save and Add Another retains the saved field and clears crop details. Main area totals exclude ordinary intercrop overlap. Disposable PostgreSQL and mobile-width Chrome verified the revised workflow, and all 22 regression tests passed. Migration `0009` was applied on Neon PostgreSQL 18.7. Nine checksums matched, zero were pending, and existing tenant records and permission grants were preserved.

The unified form opens from More → Masters → Crop Masters. On save it returns to Crop Masters with confirmation. The central + menu remains reserved for daily operations.

On November 27, 2026, the operator confirmed all five final physical Android Crop Masters checks and approved closure. The final changes passed all 12 mobile tests and the production build. Closure verification confirmed nine matching migration checksums and zero pending. Keep internal database relationships out of farmer workflows and collect required master information in the entry flow where practical. Future daily modules must support individual crop and General Farm attribution. Advanced crop features and Cloudflare troubleshooting remain deferred.
