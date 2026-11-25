# Architecture

## Approved stack and boundaries

Use React, Vite, JavaScript, Tailwind CSS, PostCSS, and Lucide React for the frontend. Use Node.js, Express, and PostgreSQL for the backend. Use npm, Git, and GitHub for development. Any additional dependency or framework requires justification and approval.

Use a modular monolith with stateless REST APIs and one shared PostgreSQL database. Centralize input validation and error handling. Pool database connections and use parameterized SQL. Authenticate and authorize every protected operation on the backend, including organization and farm scope for users with multiple memberships. Keep operational and analytical workloads logically separate within the shared architecture.

Validate all external input. Apply least privilege and use secure password hashing. Design and test defenses against SQL injection, XSS, CSRF, and cross-tenant disclosure. Exclude credentials and sensitive data from logs. Track environment variable templates containing placeholders only.

Use route-based lazy loading and reusable components. Prefer native browser APIs, React built-in state, system fonts, and CSS or SVG for simple animations. Minimize bundle size, requests, and avoidable re-renders. Paginate large datasets, bound queries, avoid N+1 access patterns, and index for actual query patterns. Use continuous polling only where operationally necessary. Measure before optimizing. Microservices, Kubernetes, Redis, Redux, GraphQL, and heavy UI frameworks require demonstrated need and approval.

## Proposed authentication design

The product requirements, including the absolute 30-day session limit, are approved in [Product](PRODUCT.md#authentication-and-registration). The technical recommendations below await final approval.

- Normalize mobile numbers to E.164 and use a single user identity across authorized organizations and farms. Continue checking organization and farm permissions on each protected request.
- Have platform administrators invite organization owners and authorized organization administrators invite employees. Keep platform administration separate from regular farm operations.
- Generate secure, expiring, revocable, single-use invitation tokens. Allow administrators to share invitation links manually through trusted channels without paid SMS or WhatsApp APIs. Invitation acceptance establishes access to the link. Independent verification of mobile number ownership requires a separate process.
- Hash passwords with Argon2id. Use PostgreSQL-backed server-side sessions with Secure, HttpOnly cookies and CSRF protection. Shared session storage allows application instances to serve requests without local session state.
- Support administrator-assisted password recovery using secure, single-use reset links. Recommend immediate account and session revocation. Any session renewal or rotation must preserve the original absolute deadline.
- Rate-limit login attempts and record authentication audit events. Keep passwords, tokens, and session secrets out of logs.

## Provisional performance targets

The thresholds below are provisional targets.

### Milestone 3 development baseline

Measured on November 25, 2026 after a clean root `npm ci` and `npm run build:mobile` with Node.js 26.4.0, npm 11.17.0, and Vite 8.3.8. These are local production build artifacts. Compressed sizes use Node.js gzip with default settings on the emitted files.

| Initial asset | Minified bytes | Gzip bytes |
| --- | ---: | ---: |
| JavaScript | 225,086 | 70,289 |
| CSS | 9,015 | 2,556 |

### Targets

| Metric | Target |
| --- | --- |
| Initial compressed JavaScript | ≤ 150 KB |
| Initial compressed CSS | ≤ 25 KB |
| Initial application transfer | ≤ 300 KB |
| Largest Contentful Paint | ≤ 2.5 seconds at p75 |
| Interaction to Next Paint | ≤ 200 milliseconds at p75 |
| Typical API response time | < 300 milliseconds at p95, excluding cold starts |

## Repository foundation

The private root package uses native npm workspaces for `apps/mobile/` and `backend/` with one root lockfile. The local Vite dev server proxies `/api` to Express on loopback port 3000 by default. The health endpoint reports API availability without opening a database connection.

The proposed long-term layout below includes future database directories. Reserve `apps/analytics/` and `packages/shared/` for future work.

```text
farmdesk/
  apps/
    mobile/
  backend/
  database/
    migrations/
    seeds/
  docs/
  package.json
  package-lock.json
  AGENTS.md
  README.md
  .gitignore
```

## Development PostgreSQL

Use Neon-hosted PostgreSQL in Singapore. Use one lazy `pg` pool per runtime process with the pooled `farmdesk_app` connection. Run migrations with a privileged direct connection in a separate process. In managed environments, inject only the pooled credential into the API process. Use verified TLS for both paths and keep all connection details server-side.

`/api/v1/health` reports API liveness. `/api/v1/ready` checks the database on demand. The app does not poll readiness or send keep-alives, so Neon compute can suspend. Allow for cold starts during development. Future production needs separate resources, roles, and secrets. See [Database](DATABASE.md#development-database) for pool settings and migration workflow.

## Core schema and tenant isolation

The core schema separates users from organization and farm memberships. Each organization's single owner is enforced by a deferred relationship to its own membership. Employee and owner invitations enter different transactional onboarding paths. The migration role owns schema objects, and the runtime uses scoped reads with row-level security and transaction-local organization and user context.

Global identity, token, recovery, and platform administration records require controlled access paths before authentication can be built. See [Database](DATABASE.md#core-schema) for entity relationships, constraints, access boundaries and isolated verification.

## Future IoT boundary

Irrigation automation may use ESP32, MQTT, and LoRaWAN. Keep integration modular and distinguish live state, critical events, and historical telemetry. Define retention for routine telemetry and keep hardware safety independent of cloud connectivity. IoT implementation is deferred.

The proposed authentication design awaits final approval. Offline synchronization and hosting remain open. Paid services require explicit approval.
