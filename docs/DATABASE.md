# Database

## Approved engineering rules

- Use a normalized relational model in shared PostgreSQL. Enforce foreign keys and other database constraints, including constraints that prevent cross-tenant relationships.
- Authorize organization and farm access for every protected operation. Verify client-supplied farm identifiers against the authenticated user's authorized scope. Apply tenant scoping to reads, writes, summaries, and exports.
- Use parameterized SQL, pooled connections, and least-privilege database access. Keep credentials on the backend and out of source control and logs.
- Use transactions for atomic operations. Choose numeric precision to match financial amounts and agricultural quantities, and define a consistent timestamp convention.
- Capture structured operational records and preserve the history required for future reporting. Paginate large result sets and use indexes guided by tenant-scoped query patterns.
- Version SQL migrations and retain migration history. Plan backups and verify restorations before relying on them.

## Development database

Neon PostgreSQL in Singapore is the development database. Use its Free plan within the zero additional spending constraint. Compute, storage, transfer, and restore history are limited. Check current allowances and usage before increasing load. Idle compute can suspend, so initial requests may take longer or time out while it wakes. Start future production with a separate project, database and credentials. Backup retention, off-provider copies, and restore testing remain to be designed. [Neon plans](https://neon.com/pricing)

### Connections and credentials

- Use the pooled `DATABASE_URL` for the runtime role and `DATABASE_URL_DIRECT` for the migration role. Both URLs must point to the same development branch endpoint and database.
- Keep URLs in the ignored backend environment file or inject them into the process that needs them. Use the example file for placeholders. Keep secrets out of logs, frontend configuration, source control and issue reports.
- Require certificate and hostname verification. Neon URLs with `sslmode=require` are upgraded in memory to `verify-full`. Preserve the Neon channel-binding URL option and enable pg negotiation when supplied. pg uses SCRAM channel binding when the server offers it.
- Use bound values in queries. Keep all statements of a transaction on the callback's supplied query function and await every statement before returning.

| Setting | Default |
| --- | ---: |
| `DB_POOL_MAX` | 5 per process |
| `DB_POOL_MIN` | 0 |
| `DB_IDLE_TIMEOUT_MS` | 30,000 |
| `DB_CONNECTION_TIMEOUT_MS` | 15,000 |
| `DB_STATEMENT_TIMEOUT_MS` | 10,000 |

The pool opens connections on demand and is closed during API shutdown. There are no periodic database queries. The connection and statement timeouts also apply to the direct migration connection. The runtime applies the statement timeout locally inside each transaction, including standalone query calls, so it works with Neon transaction pooling. The direct connection applies it to its session.

### Administrator setup

1. In the Neon console, select the Singapore development project and branch, confirm the endpoint and database, and keep the existing owner or designated DDL-capable role for migrations. Connect directly as that role using a PostgreSQL SQL client.
2. Check that `farmdesk_app` is absent. If it already exists, review its ownership, role memberships, and privileges before using it. For a new role, run the following on the development branch.

   ```sql
   CREATE ROLE farmdesk_app LOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS;
   GRANT USAGE ON SCHEMA public TO farmdesk_app;
   ```

3. Set the role password interactively with psql's `\password farmdesk_app` or through an approved private credential management workflow. Grant `CONNECT` on the confirmed development database if it is not already effective. Avoid granting membership in owner or managed administrative roles.
4. Verify effective grants, including those inherited via `PUBLIC`. The runtime role must lack database and persistent schema `CREATE`, ownership or alter rights on application objects, superuser, role creation, database creation, and RLS bypass. PostgreSQL commonly grants `TEMPORARY` to `PUBLIC`. If available, review it and any required database-wide grant changes with the administrator before making them. Grant only explicit DML on future runtime tables and sequence usage where needed. Keep the migration table controlled by the migration role.
5. Use Neon Connect to obtain the pooled URL as `farmdesk_app` and update only the local `DATABASE_URL`. Retain the privileged URL as `DATABASE_URL_DIRECT` for database commands. Run `npm run db:check` and inspect the reported privilege flags before using the runtime role.

### Migration workflow

1. Compare the pooled and direct host identifiers and database name with the intended development branch in the Neon console. Run the direct verification command from the README and verify the returned database name. Set `DB_MIGRATION_DATABASE` to that confirmed name and `DB_MIGRATION_ENDPOINT` to the confirmed direct hostname in `backend/.env.migrations`. Load the environment files explicitly when using the migration runner.
2. Run the migration runner with `status` to list pending files. Use consecutive filenames such as `0001_description.sql`. Treat every applied file as immutable and preserve LF line endings for checksums.
3. Validate the change on disposable PostgreSQL. Then run `migrate` against the verified Singapore Neon development branch named `production`. Routine non-destructive migrations have standing approval on this branch. Obtain separate approval for destructive schema changes, potential data loss, resets, significant irreversible transformations, actual production database changes, or tenant business record changes outside the approved scope.
4. Verify the target and run `status` again to confirm the applied checksums and zero pending migrations. The runner matches pooled and direct targets, holds a session advisory lock, and commits each file with its tracking record. Use transactional SQL and make follow-up changes in new migration files. Startup never applies migrations.

## Core schema

The three Milestone 5 migrations create 13 tables in the migration-owned `farmdesk` schema. No supporting tables or extensions are needed. The migration runner keeps tracking in `public.schema_migrations`.

```mermaid
erDiagram
    USERS ||--o{ ORGANIZATION_MEMBERSHIPS : joins
    ORGANIZATIONS ||--|{ ORGANIZATION_MEMBERSHIPS : includes
    ORGANIZATION_MEMBERSHIPS ||--o| ORGANIZATIONS : owns
    ORGANIZATIONS ||--o{ FARMS : contains
    ORGANIZATIONS o|--o{ ROLES : customizes
    ORGANIZATION_MEMBERSHIPS ||--o{ FARM_MEMBERSHIPS : qualifies
    FARMS ||--o{ FARM_MEMBERSHIPS : includes
    ROLES ||--o{ ORGANIZATION_MEMBERSHIPS : assigns
    ROLES ||--o{ FARM_MEMBERSHIPS : assigns
    ROLES ||--o{ ROLE_PERMISSIONS : defines
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : lists
    USERS ||--o| PLATFORM_ADMINS : identifies
    USERS ||--o{ SESSIONS : authenticates
    USERS ||--o{ INVITATIONS : issues
    ORGANIZATIONS o|--o{ INVITATIONS : targets
    ORGANIZATION_MEMBERSHIPS o|--o{ INVITATIONS : accepts
    USERS ||--o{ PASSWORD_RESET_TOKENS : resets
    USERS o|--o{ AUTH_EVENTS : participates
    ORGANIZATIONS o|--o{ AUTH_EVENTS : scopes
    FARMS o|--o{ AUTH_EVENTS : scopes
```

### Tables and columns

Entity IDs default to PostgreSQL 18 `uuidv7()`. Membership and grant tables use composite keys. Permissions use stable text codes and platform administrators use the referenced user ID. All timestamps are `timestamptz`. The service sets `updated_at` during profile or membership updates.

| Table | Columns and relationships |
| --- | --- |
| `users` | UUID, globally unique E.164 `mobile_number`, `password_hash`, active or disabled status, creation and update times. The service normalizes input and validates country calling codes. |
| `organizations` | UUID, `owner_user_id` scoped to an organization membership and required outside the pending state, name, individual or company type, country, currency, optional email, pending, active, suspended or archived status, creation and update times. |
| `organization_memberships` | Organization and user key, organization-scoped role, active or inactive status, creation and update times. Active membership requires an active user. |
| `farms` | UUID, organization, name, optional `numeric(18,3)` `total_area_m2`, display unit, optional locality, district, region, coordinate pair, country, validated IANA timezone, active or archived status, creation and update times. |
| `farm_memberships` | Farm and user key, organization, farm-scoped role, active or inactive status, creation and update times. Composite keys require the farm and organization membership to match. Active farm membership requires active organization membership. |
| `roles` | UUID, organization, role scope, code, name, active or archived status, creation and update times. A null organization identifies a template. The generated organization key reserves the zero UUID for templates. |
| `permissions` | Code, platform, organization or farm scope, description. The catalogue is managed through migrations. |
| `role_permissions` | Role and permission key, organization and scope. Composite keys require the grant to match the role's organization and the permission's scope. |
| `platform_admins` | User key, active or revoked status, creation and revocation times. Tenant roles cannot reference platform privileges. |
| `sessions` | UUID, user, unique 32-byte token digest, active, revoked or expired status, creation, expiry and revocation times. |
| `invitations` | UUID, kind, issuer, intended E.164 number and optional existing user, tenant role and organization for employee invitations, proposed name and type for owner onboarding, unique 32-byte token digest, lifecycle status and timestamps, accepted membership. |
| `password_reset_tokens` | UUID, subject user, issuer, unique 32-byte token digest, pending, consumed, revoked or expired status, creation, expiry, consumption and revocation times. |
| `auth_events` | UUID, enumerated event type, optional actor and subject, optional organization and farm, occurrence time. Farm context must match the organization. |

India, INR, acres and Asia/Kolkata are defaults. Country and currency are checked for code format, with valid codes verified by the service. Coordinate bounds are ±90° latitude and ±180° longitude with up to six decimal places. Farm areas use square metres and a configurable display unit. Farmland tenure belongs to future parcel records. Future money columns should use `NUMERIC` with an explicit currency and scale.

Foreign keys preserve history by blocking referenced deletes. Archive organizations, farms and roles and deactivate users and memberships through controlled transactions. Archive does not cascade. Any physical purge or anonymization needs a retention policy and explicit dependency handling. Indexes cover membership lookup by user and role, tenant profiles through their composite keys, foreign key references, unique mobile and token lookup, pending invitation lookup and chronological audit access.

### Ownership and onboarding

- Every organization outside the pending state has one owner pointer. A deferred composite foreign key requires that owner's membership in the same organization. Active organizations additionally require the membership to be active, and active organization membership requires an active user. Archive retains the historical owner pointer and membership. Restoring an organization requires an active owner again.
- Milestone 7 creates a pending organization and its owner invitation together. Acceptance verifies the current issuer and intended identity, creates or resolves the user, copies templates, inserts the owner membership, consumes the invite, and activates the pending organization atomically. Employee invitations carry a tenant role and can only be accepted into their own active organization.
- Ownership transfer will be a controlled operation that locks the organization and changes the owner pointer and affected memberships in one transaction. Deferred constraints validate the final state at commit. Authorization, actor identity, reauthentication or approval rules, and audit events belong to the service transaction. Ownership cannot be assigned via role grants. The runtime role has no direct path to update the owner pointer.

### Roles and permissions

Seed four templates, `organization_admin`, `organization_member`, `farm_manager`, and `farm_member`. Tenant roles copy templates and customize grants within their own scope. A membership can reference only a concrete role from its organization and the proper scope. An active user can hold different roles at different farms.

The permission catalogue is limited to platform organization invitations, platform administrator management and assisted recovery, organization profile read and update, farm creation, organization membership and role management, farm profile read and update, and farm membership management. The administrator and manager templates receive their scope's core permissions. Member templates receive profile read permission for their scope.

There is no role hierarchy. Resolve active user, active organization, active membership, active assigned role and its same-scope grants. A farm permission requires an active membership at that farm and an active parent organization membership. An active structural owner is eligible for tenant-wide farm access and owner-only operations. An organization administrator's organization-scoped permission does not automatically grant farm-scoped permissions. Platform administration is checked from its separate table through a controlled path. Delegation rules, permission prerequisites and safeguards against self-escalation must be implemented before role management is exposed.

### Tenant isolation and privileged paths

- The migration role owns the schema and tables. `farmdesk_app` has explicit read access to tenant profiles, active self-memberships, tenant roles and their grants, plus the static permission catalogue. It has no tenant DML, auth-table access, schema ownership, platform grant access or migration-tracking writes. The schema has no `PUBLIC` access.
- Row-level security filters tenant reads by the transaction-local organization and identity. An active member sees that organization, their own memberships, and active roles in that organization. A farm read requires an active farm membership or structural ownership. These policies establish row scope. Detailed endpoint authorization must also evaluate effective permissions. Runtime mutations are denied at the privilege layer until authorized operations exist.
- The pool starts every transaction with blank local `farmdesk.organization_id` and `farmdesk.user_id`. Future server code must derive the user from the authenticated session, validate the requested organization, and use parameterized `set_config(name, value, true)` through the same transaction callback. Missing context exposes no tenant rows. These settings are a trusted server input, so they protect against accidental unscoped queries and pool reuse. They cannot authenticate whoever can issue arbitrary SQL as `farmdesk_app`.
- Pre-authentication mobile lookup and session lookup, owner and employee invitation acceptance, administrator-assisted password recovery, and platform administrator actions require separate controlled database operations. Use dedicated least-privilege roles or narrowly scoped functions with fixed search paths, schema-qualified references and explicit execution grants if later approved. These operations must validate the actor, target and authorization, limit returned data, and keep privileged migration credentials out of the runtime. Milestone 6 adds the controlled functions described below.
- Use high-entropy tokens and persist only 32-byte digests. Future consumers must atomically lock or conditionally update the still-pending, unexpired token with the dependent mutation. The service must preserve original session creation during rotation, reject expired or revoked sessions, and revoke sessions during account disable or password reset as appropriate. The database caps the absolute session interval at 720 hours. Milestone 6 implements throttling, hashing, cookies, CSRF and recovery checks. Future administrative tools must deliver links privately.

### Migration sequence and isolated verification

| Migration | Purpose |
| --- | --- |
| `0001_identity_tenancy.sql` | Identity, organizations, structural ownership, farms, memberships, platform administrators and core permission templates. |
| `0002_authentication_records.sql` | Sessions, invitations, password reset tokens and authentication audit events. |
| `0003_tenant_access.sql` | Explicit runtime grants, default-deny authentication tables, transaction context helpers and tenant row policies. |

Create or select an isolated child branch of the Singapore development branch in Neon within the existing Free plan allowance. Use the child's pooled runtime and direct migration URLs in ignored local files, such as `backend/.env.isolated` and `backend/.env.isolated.migrations`. Set `DB_MIGRATION_DATABASE` and `DB_MIGRATION_ENDPOINT` using the child's confirmed database and direct hostname. Keep the main development settings separate.

Run the existing runner with those two files from the repo root. Start with `status` and inspect the isolated target's table inventory. Use `migrate` only after confirming the child target, then repeat it to verify a no-op and run `status` again.

```sh
node --env-file=backend/.env.isolated --env-file=backend/.env.isolated.migrations backend/scripts/migrations.js status
```

Use isolated fixtures to exercise structural ownership, scope constraints, lifecycle checks and RLS. Compare the restricted runtime's reads under two organizations and without context, verify mutation and DDL denial, and test context reuse through the actual pool. Report results and obtain approval separately before applying to main development.

## Milestone 6 authentication access

`0004_authentication_access.sql` adds seven-day invitation and 30-minute reset caps, a reset verification reference and a unique pending reset per user. It extends the audit event catalogue. It preserves the core tables and all earlier migration files.

The migration role creates `farmdesk_auth_executor` as a restricted non-login role and owns the tables. The executor owns only the authentication functions. It has explicit table reads and narrowly named insert or update column grants behind command-specific RLS policies. It cannot change audit history, own application tables, bypass RLS or log in. Its temporary schema `CREATE` grant is removed in the same migration. `farmdesk_app` receives execute grants only on the public contract functions and has no executor membership. Functions have a fixed `pg_catalog, pg_temp` search path, qualified application names and no `PUBLIC` execution grants. Private authority checks cannot be invoked directly by the runtime.

Login looks up one active normalized identity and the backend performs Argon2id verification. The function that opens a session rechecks the expected hash under the transaction lock. Session, invitation and reset functions identify actors or targets from digests and current database state. Workspace authorization resolves the session, active tenant membership and scoped permission, and then sets local context using the same checked-out client. Each transaction begins with empty context. Tenant RLS remains a defense against accidental scope omissions. The trusted backend runtime credential can invoke the authentication contract, including the narrowly scoped hash lookup and session minting path. An attacker with arbitrary SQL as that role can abuse those entry points. Keep the credential server-only, bind parameters, and never provide end users a SQL interface.

### Invitation and recovery operations

- An authenticated platform administrator can issue owner onboarding invitations. An active organization owner or a member with membership-management authority can issue tenant invitations within the active organization. Delegated issuers can assign only active organization roles whose permissions they already hold. Farm assignments stay separate. The service rechecks issuer and scope at validation and acceptance.
- Issuers provide the invited number, and the recipient cannot substitute one. Existing users authenticate as that same identity, keep their password, and cannot overwrite an active role through acceptance. An owner invite creates a new organization with a structural owner and cloned templates. Issuance returns a raw token once to trusted administrative code. The recipient posts it from a URL fragment. Validation only reveals the sign-in requirement to the holder of a valid invite.
- An authorized organization administrator may recover eligible staff with one active organization membership. An organization owner may recover eligible administrators in their organization. Recovery of owners and users with multiple active organization memberships is platform-scoped. Platform administrators are excluded from these flows. Recovery for a platform administrator requires a separate protected operator process with two-person approval and independently verified identity before any credential or session change.
- An authorized issuer must verify identity out of band against existing organization records and a trusted communication channel. Keep the restricted verification record separately and pass its opaque reference to the service. Never record proofs, credentials or raw links in authentication audit events. Issuing a new link revokes older pending links. Consumption rechecks current authority, expires after 30 minutes, atomically changes the password and revokes target sessions. A new login is required.
- Relevant authority changes and token operations share a transaction advisory lock. Statement triggers acquire the same lock for identity status, ownership, membership, role, grant and platform-admin changes. This protects recovery scope and concurrent invitations under transaction pooling. Keep triggers enabled and use the same boundary in future administrative operations. The lock serializes security-sensitive writes across this instance's database and should be measured under sustained load.
- Audit events are inserted through fixed-scope functions. The runtime cannot read, update or delete audit rows directly. Record minimal actor, subject, event and applicable tenant IDs. Decide retention, access review and export policy before production. Session expiry is evaluated on access. A bounded operator cleanup can be added when retention is approved.

### First platform administrator

Apply the tested migration with explicit approval before bootstrapping. Use a private interactive terminal at the repository root, independently confirm the development target and keep the direct credential in the ignored migration environment file.

```sh
node --env-file=backend/.env.migrations backend/scripts/bootstrap-platform-admin.js
```

The operator enters a mobile number, types the initial password twice into hidden prompts, and types `BOOTSTRAP`. The command checks the confirmed endpoint and database, refuses runtime credentials, and refuses a second bootstrap even if the first administrator was later revoked. It creates a new user and platform assignment atomically and records `platform_admin_granted`. The password is never a command-line argument or output. An existing account needs a separate reviewed assignment procedure. No public bootstrap or administrative link-issuance endpoints exist.

## Milestone 7 platform operations

Migration `0005_platform_operations.sql` extends the existing tables. It adds pending and suspended organization states, a unique create request ID, a foreign key from an owner invite to its pending organization, a unique pending owner invitation per organization, and a short audit reason. Earlier migrations remain immutable. No new application tables are required.

- An organization is pending exactly when its owner is null. All other states retain an owner membership. Active organizations still require an active owner. Platform creation records a pending row, owner invite, and audit events in one transaction. The client supplies a UUID request ID. Repeating that ID returns the existing record and omits the raw link.
- Owner acceptance requires a pending organization and an active platform issuer. It binds the invite to the specified mobile number and any existing identity, clones role templates, installs the structural owner, and activates the same organization in one transaction. Existing accounts authenticate normally and preserve their password. Legacy unbound owner invitations become unusable. Replace them by creating a pending organization and issuing a new link.
- Replacements revoke earlier outstanding owner links in the same transaction. The interface derives expired status from the timestamp even if the stored status is pending. Share seven-day links privately. The trusted origin comes from `AUTH_ORIGIN` or the local development default. Only the new mutation response contains the raw fragment link.
- Suspension requires a reason and confirmation. It preserves memberships and sessions, excludes the tenant from workspace summaries, and denies tenant reads, invitation acceptance and tenant-scoped recovery while suspended. Reactivation requires an active owner membership and active account. The protected tenant workspace function holds a shared transaction lock. Platform mutations and authority changes acquire the matching exclusive lock. Future offline support must invalidate cached data and revalidate tenant status before syncing or displaying stale records.
- Global account deactivation protects platform-assigned accounts and owners, disables other eligible accounts, marks tenant memberships inactive and revokes sessions. Reactivation restores login eligibility. Membership restoration is a separate tenant authorization action. No permanent deletion or impersonation is available.
- The platform executor is a separate non-login role with a fixed function search path, limited column grants and role-specific RLS policies. The backend uses only the runtime role, which can execute controlled platform functions. The executor has no password-hash or historical token-hash read grants, no role-assignment writes, no DDL grants, and no access to operational records. A session and current platform assignment are verified after acquiring the operation lock.
- Platform recovery calls the existing issuance and consumption functions. Verify the person out of band using independently held organization records and an established trusted contact. Record the check in an approved restricted system and enter only its opaque reference and a short reason. The confirmation records the operator's assertion. It does not prove identity. Use the 30-minute private link and separate protected procedures for platform accounts. Replace links by issuing again.
- Audit entries cover organization creation, profile updates, suspension, reactivation, invitation issuance and revocation, account status changes, and recovery authorization. Reasons must exclude credentials, links and identity evidence. Successful business writes and their audit records commit together. Platform audit views are read-only and paginated.

Use the existing migration runner against a disposable or isolated database to verify changes. Migration `0005` was applied to the Singapore development branch with approval. Platform workspace discovery and platform APIs require this schema.

### Open decisions

Confirm which owner transitions require additional approval, broader delegated permission management rules, audit retention and backup and restore objectives. Operational tenancy and financial precision remain to be designed.

## Milestone 8 tenant management

Migration `0006_tenant_management.sql` extends the existing schema and leaves migrations `0001`–`0005` intact. It adds a tenant execution role and controlled functions, a tenant-aware invitation-to-farm assignment table, lifecycle and audit support, and indexes for farm and audit pagination. Runtime keeps its existing tenant read grants, RLS and function execution grants. The non-login tenant executor owns its controlled entry point, has narrowly scoped write grants, and uses transaction-local organization and user IDs. Only the migration role owns application tables. The Singapore development database is on `0006`.

### One role per organization

The original schema stores both an organization role and a required role on each farm membership. It also ties permission scope to role scope. The forward migration makes the legacy farm role reference nullable, preserves its historical values, and removes it from effective authorization. New farm assignments omit that role. Organization roles can hold farm-scope permission grants through a separate role-scope key. Permission scope stays part of the permission catalogue and still determines whether the requested action needs a farm assignment. Owner authority follows the protected organization owner reference.

Global templates and existing organization copies remain immutable. Custom organization roles may be cloned from either template scope and edited through the controlled function. Delegated administrators can grant only permissions they hold. The owner controls delegation of role and team administration. Delegated administrators cannot modify their own role, manage privileged peers, or grant access beyond their assigned farms. An owner may grant any implemented tenant permission. Role removal is excluded from this milestone. Legacy per-farm grants are historical only and need explicit reconciliation into organization roles if an environment contains them.

### Profiles, farms and declared area

Tenant profile edits allow name and contact email. Farm profiles use the existing table and validation for paired coordinates and IANA timezones, and a tenant-scoped request ID prevents duplicate creation. Farm names are searchable. Country defaults from the organization, time zone defaults to Asia/Kolkata and the preferred unit defaults to acres. Existing schema has no description field.

Convert a decimal string in PostgreSQL using NUMERIC multiplication, round once to the nearest 0.001 m² with half ties rounded up, and store in `numeric(18,3)`. Keep null for unknown and store a declared zero as 0.000. The overview reports the sum of known areas and counts active farms with unknown area. The preferred unit is retained. Summary views group thousands, show at most two decimals, and use a less-than threshold when a positive amount would round to zero. Edit fields use an independent conversion. Existing area is preserved when the edit field is untouched, including a unit-only change.

| Unit | Square metres per unit |
| --- | ---: |
| Acre | 4046.8564224 |
| Cent | 40.468564224 |
| Hectare | 10000 |
| Square metre | 1 |
| Square foot | 0.09290304 |

Archive and restore require distinct confirmed operations. Archived farms remain readable to the owner and assigned users with farm profile permission. Archiving preserves assignments, and restoration retains them. The existing active-workspace authority check rejects archived farms. Future operational mutations must check the active farm status and hold the shared authority lock through commit. Farm lifecycle and assignment changes acquire the exclusive lock, preventing a protected mutation from passing its check concurrently and committing after an archive.

### Membership, invitations and recovery

Deactivation removes active farm assignments and tenant access while preserving the account, other memberships and historical rows. Reactivation requires a fresh role and explicit assignment list. A single membership edit or invitation supports up to 100 selected farms. A pre-existing membership with more active assignments cannot use the replacement edit path.

Employee invitations bind the intended mobile number, current role grants, the membership revision and tenant-constrained farm IDs. Acceptance rechecks issuer authority and farm eligibility, rejects active memberships, serializes concurrent attempts, and activates the membership and approved assignments atomically. Legacy pending employee invitations without a role snapshot are ineligible. Owner onboarding uses its existing separate path. Invitation lists expose status and timing without token digests.

Tenant recovery narrows the existing 30-minute reset flow. A scope stored with the reset verifies the issuer and the target's sole active organization again at validation and consumption. Owner and multi-organization account recovery uses existing platform authority. Platform accounts still require the separate operator procedure. Successful consumption revokes existing sessions. Tenant issuance records the tenant audit event in the same transaction. An operator must verify identity out of band and enter the approved opaque verification reference.

Tenant audit events cover profile, farm, membership, assignment, role, invitation and recovery mutations. The restricted tenant viewer returns paginated event metadata from the requesting organization. Platform-only events, secrets and verification references are excluded.

Issuance returns the authoritative expiry from the committed database transaction. The application generates the token and supplies its SHA-256 digest as a bound value. PostgreSQL never receives the raw token or full link. Employee invitation and tenant recovery expiry are seven days and 30 minutes respectively.

## Milestone 10 basic field management

Migration `0007_field_management.sql` adds `farmdesk.fields` with a composite organization and farm foreign key, exact `numeric(18,3)` canonical area, display unit, tenure, notes, lifecycle status, timestamps and revision. It reuses the farm conversion and rounding rules. Inputs that round to zero are rejected. The partial unique index enforces case-insensitive active names per farm, and the list index supports status-based pagination.

The five farm permissions are `field.read`, `field.create`, `field.update`, `field.archive` and `field.delete`. Restore uses `field.archive`. Structural owners inherit access, and other actors need the current organization-role grant and an active farm assignment. Existing grants stay as recorded. The mobile farm shell also uses its existing `farm.profile.read` entry requirement.

The restricted tenant executor owns the controlled field entry point, holds the shared authority lock through commit and uses farm- and organization-scoped RLS. Direct runtime access to the table is revoked. Archived farms permit field reads. Every mutation requires an active farm. Conditional revision updates serialize changes on the same field and reject stale operations.

The existing audit stream records field identities, operation, actor, tenant, farm and time. The audit field UUID survives deletion, and the creation event also serves as the retry receipt. Future business relationships must use tenant-aware restrictive foreign keys and check that the farm and field accept writes when linking new business records.
## Milestone 11 basic crop management

Migration `0008_crop_management.sql` adds organization-scoped crops and farm-scoped cultivation. Cultivation has restrictive tenant-aware references to the field and crop, exact canonical area, a lifecycle status and a closing date. The controlled runtime entry point requires the current crop or cultivation permission and an active farm assignment for farm-scoped actions. Existing role grants are preserved.

The field row lock serializes cultivation starts and moves with field archiving. The archive trigger rejects fields with active cultivation. Crop row locks prevent archived crops from being assigned to new cultivation. Cultivation writes and audit records commit together. Historical cultivation retains its crop and field links, and future business records must reference cultivation with restrictive foreign keys.

Migration `0009_simplify_crop_management.sql` adds main/intercrop classification, an existing-crop flag, expected harvest date and recurring-harvest status to cultivation. Earlier records are treated as existing main crops, with recurring status inferred from their master until edited. The controlled entry point reuses an active crop name or creates it with `crop.create`. Inline field creation requires `field.create`. A failed crop save rolls back the related inserts and audit events. Creation retries use the cultivation audit receipt.
