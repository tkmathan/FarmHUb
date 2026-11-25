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

## Unresolved

- Phase 1 workflows, required summaries, entities, roles, and membership rules.
- Platform administrator break-glass procedure and the operations and scope of future administration interfaces.
- Handling of changed or recycled numbers and the organization-specific evidence required for assisted recovery.
- Audit access and retention, session cleanup and deployment-wide rate limiting.
- Offline scope, retry behavior, and conflict handling.
- Ownership transfer approval, delegated permission assignment, future financial precision, data retention, and recovery objectives.
- Colors and navigation.
- Future production database and hosting within budget, including backup retention, recovery objectives and restore testing.
