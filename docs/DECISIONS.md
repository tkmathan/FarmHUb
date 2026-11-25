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

## Milestone 5 schema decisions

- Organizations are the tenancy boundary, including for individual farms. A deferred owner-to-membership foreign key protects structural ownership and permits a future atomic transfer.
- Keep tenant role templates and tenant-specific permissions separate from platform administrator assignments. Use scope-compatible grants and organization-aware foreign keys.
- Give the runtime explicit read access under row-level security. Restrict mutations and pre-authentication access until controlled operations are designed.
- Use native PostgreSQL 18 UUIDv7, square metres and configurable display units. Use India, INR and Asia/Kolkata as defaults. Support English and defer parcel tenure and independent labour records.

On November 25, 2026, Milestone 5 was verified on disposable PostgreSQL 18.3 and applied with approval to the Singapore development branch named `production`. The isolated Neon branch run was skipped for this rollout. The post-apply status was three applied and zero pending.

## Proposed

- Adopt the repository layout in [Architecture](ARCHITECTURE.md) as each directory becomes necessary.
- Use one approved operational workflow as the first end-to-end implementation milestone.

### Authentication proposals pending final approval

The [proposed authentication design](ARCHITECTURE.md#proposed-authentication-design) covers E.164 normalization and a shared identity across authorized memberships, separate platform administration and delegated invitations, manually shared single-use invitation links, Argon2id, PostgreSQL-backed sessions and CSRF protection, administrator-assisted password recovery, immediate revocation, login rate limiting, and authentication auditing.

## Unresolved

- Phase 1 workflows, required summaries, entities, roles, and membership rules.
- Final approval of the authentication proposals, including platform administrator bootstrap, invitation and recovery permissions, and the scope of account versus membership revocation.
- Default country for local-format numbers, handling of changed or recycled numbers, and checks administrators use before assisting with recovery.
- Invitation and reset lifetimes, session idle timeout within the approved absolute cap, login rate limits, and audit access and retention.
- Offline scope, retry behavior, and conflict handling.
- Ownership transfer approval, delegated permission assignment, future financial precision, data retention, and recovery objectives.
- Branding, colors, and navigation.
- Future production database and hosting within budget, including backup retention, recovery objectives and restore testing.
