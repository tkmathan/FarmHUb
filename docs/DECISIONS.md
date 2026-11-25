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

## Proposed

- Adopt the repository layout in [Architecture](ARCHITECTURE.md) as each directory becomes necessary.
- Use one approved operational workflow as the first end-to-end implementation milestone.

## Unresolved

- Phase 1 workflows, required summaries, entities, roles, and membership rules.
- Authentication and session approach, offline scope, retry behavior, and conflict handling.
- Tenant constraint details, numeric precision, timestamp convention, retention, and recovery objectives.
- Branding, colors, and navigation.
- Hosting and production operations within budget.
