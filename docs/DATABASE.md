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
3. Run the migration runner with `migrate` explicitly after the applicable review and approval. The runner matches the pooled and direct targets, verifies the connected database, holds a session advisory lock on the direct connection, and initializes `public.schema_migrations` when needed. Each file and its tracking record commit together. Use only transactional SQL and leave transaction control to the runner. Failures roll back the active file. Follow-up changes use new versioned files.
4. Verify state with `status`. Startup never applies migrations. The tracking table records version, filename, SHA-256 checksum and application time.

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
| `organizations` | UUID, required `owner_user_id` scoped to an organization membership, name, individual or company type, country, currency, optional email, active or archived status, creation and update times. |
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

- Every organization row has one owner pointer. A deferred composite foreign key requires that owner's membership in the same organization. Active organizations additionally require the membership to be active, and active organization membership requires an active user. Archive retains the historical owner pointer and membership. Restoring an organization requires an active owner again.
- Owner onboarding invitations have no organization row yet. They carry the proposed organization name and type and target either a new mobile identity or an existing user. The service verifies and locks the pending invite, checks its expiry and identity binding, creates or resolves the account, creates the organization, copies role templates, inserts the owner membership, and consumes the invite in one transaction. The accepted invite references the resulting membership. Existing-organization invitations carry a tenant role and can only be accepted into that organization.
- Ownership transfer will be a controlled operation that locks the organization and changes the owner pointer and affected memberships in one transaction. Deferred constraints validate the final state at commit. Authorization, actor identity, reauthentication or approval rules, and audit events belong to the service transaction. Ownership cannot be assigned via role grants. The runtime role has no direct path to update the owner pointer.

### Roles and permissions

Seed four templates, `organization_admin`, `organization_member`, `farm_manager`, and `farm_member`. Tenant roles copy templates and customize grants within their own scope. A membership can reference only a concrete role from its organization and the proper scope. An active user can hold different roles at different farms.

The permission catalogue is limited to platform organization invitations, platform administrator management and assisted recovery, organization profile read and update, farm creation, organization membership and role management, farm profile read and update, and farm membership management. The administrator and manager templates receive their scope's core permissions. Member templates receive profile read permission for their scope.

There is no role hierarchy. Resolve active user, active organization, active membership, active assigned role and its same-scope grants. A farm permission requires an active membership at that farm and an active parent organization membership. An active structural owner is eligible for tenant-wide farm access and owner-only operations. An organization administrator's organization-scoped permission does not automatically grant farm-scoped permissions. Platform administration is checked from its separate table through a controlled path. Delegation rules, permission prerequisites and safeguards against self-escalation must be implemented before role management is exposed.

### Tenant isolation and privileged paths

- The migration role owns the schema and tables. `farmdesk_app` has explicit read access to tenant profiles, active self-memberships, tenant roles and their grants, plus the static permission catalogue. It has no tenant DML, auth-table access, schema ownership, platform grant access or migration-tracking writes. The schema has no `PUBLIC` access.
- Row-level security filters tenant reads by the transaction-local organization and identity. An active member sees that organization, their own memberships, and active roles in that organization. A farm read requires an active farm membership or structural ownership. These policies establish row scope. Detailed endpoint authorization must also evaluate effective permissions. Runtime mutations are denied at the privilege layer until authorized operations exist.
- The pool starts every transaction with blank local `farmdesk.organization_id` and `farmdesk.user_id`. Future server code must derive the user from the authenticated session, validate the requested organization, and use parameterized `set_config(name, value, true)` through the same transaction callback. Missing context exposes no tenant rows. These settings are a trusted server input, so they protect against accidental unscoped queries and pool reuse. They cannot authenticate whoever can issue arbitrary SQL as `farmdesk_app`.
- Pre-authentication mobile lookup and session lookup, owner and employee invitation acceptance, administrator-assisted password recovery, and platform administrator actions require separate controlled database operations. Use dedicated least-privilege roles or narrowly scoped functions with fixed search paths, schema-qualified references and explicit execution grants if later approved. These operations must validate the actor, target and authorization, limit returned data, and keep privileged migration credentials out of the runtime. This schema includes no security-definer functions.
- Use high-entropy tokens and persist only 32-byte digests. Future consumers must atomically lock or conditionally update the still-pending, unexpired token with the dependent mutation. The service must preserve original session creation during rotation, reject expired or revoked sessions, and revoke sessions during account disable or password reset as appropriate. The database caps the absolute session interval at 720 hours. Login throttling, hashing configuration, cookie and CSRF handling, trusted link delivery, and recovery checks remain application work.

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

### Open decisions

Confirm which owner transitions require additional approval, how delegated roles can grant permissions, invitation and reset lifetimes, immutable audit retention, account recovery identity checks, and backup and restore objectives. Operational tenancy and financial precision remain to be designed.
