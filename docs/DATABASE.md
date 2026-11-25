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

1. Compare the pooled and direct host identifiers and database name with the intended development branch in the Neon console. Run `npm run db:check -- --direct` and verify the returned database name. Set `DB_MIGRATION_DATABASE` to that confirmed name and `DB_MIGRATION_ENDPOINT` to the confirmed direct hostname in `backend/.env`.
2. Run `npm run db:status` to list pending files. Use consecutive filenames such as `0001_description.sql`. Treat every applied file as immutable and preserve LF line endings for checksums.
3. Run `npm run db:migrate` explicitly. The runner matches the pooled and direct targets, verifies the connected database, holds a session advisory lock on the direct connection, and initializes `public.schema_migrations` when needed. Each file and its tracking record commit together. Use only transactional SQL and leave transaction control to the runner. Failures roll back the active file. Follow-up changes use new versioned files.
4. Verify state with `npm run db:status`. Startup never applies migrations. The tracking table records version, filename, SHA-256 checksum and application time.

## Proposed authentication data design

These proposals are pending final approval. Schema and migration design remain open.

- Store a single user identity with an E.164-normalized mobile number and an Argon2id password hash. Represent access through organization and farm memberships with tenant-scoped constraints.
- Track invitation expiry, revocation, and redemption. Make redemption atomic with the associated account or membership change so concurrent attempts can redeem a token only once. Apply single-use semantics to administrator-assisted password reset links.
- Store sessions in PostgreSQL and retain the original creation time across rotation to enforce the approved absolute 30-day limit. Check session and account status on protected requests so revocation takes effect on subsequent authorization checks.
- Record authentication audit events with access controls and a defined retention policy. Keep passwords, raw tokens, and session secrets out of audit records.

## Pending design

Approve the product workflows and entity relationships before finalizing a schema or writing migrations. Resolve organization ownership, farm membership, authorization scope, and cross-tenant constraint design. Define units and precision, timestamp handling, history and retention, and backup recovery objectives. Evaluate database-level tenant controls once access patterns and roles are defined.
