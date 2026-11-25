# Database

## Approved engineering rules

- Use a normalized relational model in shared PostgreSQL. Enforce foreign keys and other database constraints, including constraints that prevent cross-tenant relationships.
- Authorize organization and farm access for every protected operation. Verify client-supplied farm identifiers against the authenticated user's authorized scope. Apply tenant scoping to reads, writes, summaries, and exports.
- Use parameterized SQL, pooled connections, and least-privilege database access. Keep credentials on the backend and out of source control and logs.
- Use transactions for atomic operations. Choose numeric precision to match financial amounts and agricultural quantities, and define a consistent timestamp convention.
- Capture structured operational records and preserve the history required for future reporting. Paginate large result sets and use indexes guided by tenant-scoped query patterns.
- Version SQL migrations and retain migration history. Plan backups and verify restorations before relying on them.

## Pending design

Approve the product workflows and entity relationships before finalizing a schema or writing migrations. Resolve organization ownership, farm membership, authorization scope, and cross-tenant constraint design. Define units and precision, timestamp handling, history and retention, and backup recovery objectives. Evaluate database-level tenant controls once access patterns and roles are defined.
