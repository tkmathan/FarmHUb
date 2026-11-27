# Architecture

## Approved stack and boundaries

Use React, Vite, JavaScript, Tailwind CSS, PostCSS, and Lucide React for the frontend. Use Node.js, Express, and PostgreSQL for the backend. Use npm, Git, and GitHub for development. Any additional dependency or framework requires justification and approval.

Use a modular monolith with stateless REST APIs and one shared PostgreSQL database. Centralize input validation and error handling. Pool database connections and use parameterized SQL. Authenticate and authorize every protected operation on the backend, including organization and farm scope for users with multiple memberships. Keep operational and analytical workloads logically separate within the shared architecture.

Validate all external input. Apply least privilege and use secure password hashing. Design and test defenses against SQL injection, XSS, CSRF, and cross-tenant disclosure. Exclude credentials and sensitive data from logs. Track environment variable templates containing placeholders only.

Use route-based lazy loading and reusable components. Prefer native browser APIs, React built-in state, system fonts, and CSS or SVG for simple animations. Minimize bundle size, requests, and avoidable re-renders. Paginate large datasets, bound queries, avoid N+1 access patterns, and index for actual query patterns. Use continuous polling only where operationally necessary. Measure before optimizing. Microservices, Kubernetes, Redis, Redux, GraphQL, and heavy UI frameworks require demonstrated need and approval.

## Authentication

Authentication uses the same-origin Express API and opaque PostgreSQL-backed device sessions. Random 32-byte values travel in host-only HttpOnly cookies and are stored as SHA-256 digests. Production cookies use Secure, SameSite=Lax and the `__Host-` prefix. Development HTTP permits configured loopback origins and a single explicit private IPv4 origin under LAN opt-in. Server expiry is absolute at 720 hours. Login creates a new session, accepting an invitation while signed in rotates that device token without extending expiry, and password changes or resets revoke all of the target's sessions. Session checks require an active account and do not write activity timestamps.

All authentication POSTs require a configured exact Origin, JSON and a double-submit CSRF token. A same-origin GET supplies the CSRF token to frontend memory and sets a matching HttpOnly cookie. Auth responses use `no-store`, `no-referrer` and `nosniff`. Authentication uses no forwarded client IP headers and Express proxy trust defaults to off. Configure an explicit canonical HTTPS `AUTH_ORIGIN` in production. If deploying behind a reverse proxy, review ingress topology and trust only the known proxy addresses after confirming it overwrites forwarding headers. With default trust, a local reverse proxy shares the IP budget across its traffic.

Node's asynchronous Argon2id uses 64 MiB, three passes, one lane, a 16-byte salt and a 32-byte digest. The service permits 15–128 Unicode code points without trimming, caps concurrent work at two jobs, and runs a same-cost dummy verification for missing and disabled accounts. Older supported parameters can be rehashed on successful login. On November 25, 2026, eight sequential samples on the Windows development host running Node 26.4.0 measured 161–180 ms for hashing and 158–220 ms for verification, with medians of 165 ms and about 171 ms respectively.

A bounded in-memory limiter uses independent IP and account or token buckets where applicable. Windows are 15 minutes and the map stores at most 8,192 entries. Excess work is rejected temporarily. The limiter resets on process restart. Multi-instance production requires coordinated throttling before deployment. No session polling or expiry writes run in the background.

The authentication service binds user and workspace access to a live session and current permissions. Protected tenant queries use a single transaction with local identity and tenant context. The runtime can execute controlled database functions but cannot access authentication tables directly. The credential and SQL injection boundary are documented in [Database](DATABASE.md#milestone-6-authentication-access).

Owner and employee invitations expire after seven days. Links use fragments and are captured into frontend memory before being removed from the visible URL. Recipients authenticate as the existing invited identity when applicable. Mobile ownership verification is out of band. Recovery is administrator-assisted and account scoped. The platform workspace issues scoped recovery links. See [Database](DATABASE.md#invitation-and-recovery-operations) for authority rules and serialized updates.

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

### Milestone 6 mobile build

The initial gzip artifacts measured 73,014 bytes of JavaScript, 2,994 bytes of CSS, and 278 bytes of HTML. The 76,286-byte total covers these local build artifacts.

## Repository foundation

The private root package uses native npm workspaces for `apps/mobile/` and `backend/` with one root lockfile. The local Vite dev server proxies `/api` to Express on loopback port 3000 by default. The health endpoint reports API availability without opening a database connection.

The combined developer launcher supervises its child processes. Local mode keeps both listeners on loopback. Windows LAN mode joins active Windows network interfaces and driver characteristics by interface GUID to select a physical private IPv4 adapter. Vite binds only to that address, checks the exact Host, and proxies to the loopback API. The selected origin becomes the canonical link origin before startup.

Remote development uses the official `cloudflared` executable with a single concrete email allowlist and the existing application sign-in. The launcher creates a temporary production build and binds an HTTP preview on loopback before launching Cloudflare. The listener stays closed to application requests until the executable reports a protected connection and an exact canonical HTTPS Quick Tunnel hostname, the existing backend starts, and database readiness succeeds. The preview and backend check that exact HTTP Host. The configured HTTPS origin drives existing Origin and CSRF checks, host-only `__Host-` cookies with Secure, HttpOnly and SameSite=Lax, and invitation and recovery links.

The preview serves the root HTML used by the hash router and allowlisted fingerprinted JS and CSS from the fresh build. It forwards only the existing versioned API, required request headers and FarmHub cookies to loopback. It discards forwarded identity and network headers. Express proxy trust stays off, so preview requests share the existing IP rate-limit budget. HTML and API responses use `no-store`. Fingerprinted assets may be cached in the browser. The preview assumes local processes and the installed executable are trusted. A tunnel exit closes the preview and stops the API. The launcher supplies only runtime database configuration to the API.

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

## Platform workspace

The platform workspace is lazy-loaded inside the mobile app. The current-user response includes a platform-access hint for workspace selection. A user with tenant and platform access selects a workspace explicitly. Every platform action rechecks the active session and current platform assignment in the database. Platform authority never substitutes for tenant membership or scoped permission.

### Platform API

All routes use `/api/v1/platform`, the existing session cookie, and no-store responses. POST and PATCH require exact Origin, JSON and CSRF. Sensitive writes use bounded rate limits. List endpoints default to 25, cap pages at 100 items, and return `{ data: { items, hasMore } }` in deterministic order. Date filters use UTC dates with an inclusive start and exclusive end.

| Method | Path | Operation |
| --- | --- | --- |
| GET | `/overview` | Aggregate platform counts |
| GET, POST | `/organizations` | Search and filter organizations, or create a pending organization and owner invite |
| GET, PATCH | `/organizations/:id` | Read or update authorized profile fields |
| POST | `/organizations/:id/suspend`, `/reactivate`, `/owner-invitation` under the same organization | Apply a confirmed lifecycle action or replace an owner invite |
| GET | `/users`, `/users/:id` | List, search, and view identity summaries |
| POST | `/users/:id/deactivate`, `/reactivate`, `/password-recovery` under the same user | Manage eligible account status or issue scoped recovery |
| GET, POST | `/invitations`, `/invitations/:id/revoke` | Filter creation and expiry summaries or revoke a link |
| GET | `/audit-events` | Filter by event, UTC date range, organization or user |

Overview totals include archived organizations in total organizations, disabled identities in registered users, active farms only in active organizations, and only unexpired pending invitations. The database computes aggregates without returning record sets to JavaScript. Search supports case-insensitive organization-name substring or literal mobile-number substring. Dashboard polling is disabled.

In disposable PostgreSQL with a small fixture, overview requests took 7–22 ms and organization listing took 4–15 ms. Each used two logical database queries and six PostgreSQL client commands including transaction setup and commit. These are local development measurements. The built login path totals 77,645 gzip bytes, with 74,088 bytes of JavaScript, 3,280 bytes of CSS and 277 bytes of HTML. The lazy platform JavaScript adds 4,836 gzip bytes. Capacity, coordinated rate limiting, audit retention, search indexing at scale and production proxy configuration require separate review.

## Organization workspace

The same mobile app loads organization administration on demand, separately from sign-in and the platform bundle. Sign-in returns a sample of up to two organizations and up to two accessible active farms per organization for automatic selection. Multiple organizations use a paginated selector. Users with both platform and tenant authority choose explicitly. Owners with zero farms open their organization dashboard. A single active farm opens directly. Owners can reach organization administration from a farm. Archives use an explicit selector. Workspace URLs carry identifiers only, and refresh and navigation resolve access against the backend.

The tenant API derives effective grants from the active organization membership's role on every request. Farm-scope reads require the corresponding grant and an active assignment. Owners inherit all tenant permissions and farm access. Sessions and tenant authority are checked under the authority lock before the controlled executor installs transaction-local actor and tenant context. RLS restricts the executor to that organization. All future operational writes must check active farm status in the same transaction that writes the record, holding the shared authorization lock until commit. Archive and restore acquire the exclusive authority lock.

### Tenant API

Routes use the `/api/v1/organizations` prefix. Scoped paths below are relative to `/:organizationId`. Writes require exact origin, JSON and CSRF validation, use action-specific field allowlists, and are rate-limited by IP and actor. Responses use `Cache-Control: no-store`. Lists default to 25 items and cap pages at 100 with deterministic ordering and a `{items, hasMore}` response. Farm search is a literal name substring and member search is a literal mobile-number substring.

| Methods | Paths | Purpose |
| --- | --- | --- |
| GET | `/` at the namespace root | List the caller's active organization workspaces |
| GET, PATCH | `/` | Read tenant profile and effective permissions, or update name and contact email |
| GET | `/overview` | Counts and declared area for accessible active farms |
| GET, POST | `/farms` | Search active or archived farms, or create with a client request ID |
| GET, PATCH | `/farms/:id` | Read farm details or update an active farm |
| POST | `/farms/:id/archive`, `/farms/:id/restore` | Confirm and audit a farm lifecycle transition |
| GET | `/members`, `/members/:id`, `/assignable-roles`, `/assignment-farms` | Browse the team and eligible assignment choices |
| PATCH, POST | `/members/:id`, `/members/:id/deactivate`, `/members/:id/reactivate` | Apply confirmed role and assignment changes or change membership status |
| GET, POST, PATCH | `/roles`, `/roles/:id`, `/permissions` | View templates and grants, create and edit custom roles, or list delegable permissions |
| GET, POST | `/invitations`, `/invitations/:id/revoke` | Review, issue, replace or revoke employee invitations |
| POST | `/members/:id/password-recovery` | Issue a recovery link for eligible single-organization staff |
| GET | `/audit-events` | View tenant security audit events |

Successful issuance returns HTTP 201 with `{data: {id, expiresAt, link}}`. Invitation input supplies `mobile`, `roleId`, `farmIds`, and optional `confirmed: true` for replacement. Recovery input supplies `reference`, `verified: true`, and `confirmed: true`. Issuance requires explicitly configured `AUTH_ORIGIN`. Links contain a fragment and use the configured origin irrespective of request routing headers. The application supplies only the token digest to PostgreSQL. Subsequent reads return ordinary record metadata. Issuance responses use `Cache-Control: no-store`.

### Milestone 8 verification

Disposable PostgreSQL 18.3 and the local Express API were used for timing. Seven warm calls per tenant endpoint measured 12–17 ms for overview, 10–22 ms for farm listing, 5–18 ms for farm detail, 3–16 ms for team listing, 3–18 ms for audit and 2–16 ms for profile. Each request ran six PostgreSQL client commands including transaction setup and commit, with two application queries. In the same run, platform overview took 4–17 ms and platform organization listing took 3–16 ms with six commands each. These samples use a small fixture and do not establish production capacity.

The final Vite build measured 74,342 gzip bytes of initial JavaScript, 3,414 CSS bytes and 278 HTML bytes, totalling 78,034 bytes. The lazy platform bundle adds 4,834 bytes and the organization and farm bundle adds 7,209 bytes. There are no new dependencies or recurring dashboard requests.


## Farm operations workspace

The single-page app lazy-loads the farm workspace separately from the platform and organization administration workspaces. Farm destinations extend the existing organization hash with `farm/:farmId/:page`. Home uses the shorter farm path. The existing edit link resolves to the full-screen form. Farm switching is available in More when authorized alternatives exist and always goes to Home. The shell unmounts on a change of organization or farm, aborting old GETs and discarding previous data. The existing farm and organization endpoints continue to authorize every request.

Register shipped modules in `farm-navigation.js` with an ID, label, icon, permission codes and an implemented flag. Optional lazy destination, dashboard, records and entry contributions use the same effective permission evaluator. Register only actual routes and use the existing backend permission model. Archived farms exclude operational write actions. Empty Operations and Records destinations have no provider requests. Farm and organization resources are reused across tabs. Switch availability reads the authorized list when More is first opened.

The farm form uses the common full-screen layout. Callers with suitable repeat-entry flows provide an explicit reset callback to advance their idempotency key and list the contextual defaults allowed to survive. Confirmation and feedback stay in the frontend, while mutation safety and scope remain server-enforced.

### Milestone 9 asset measurement

Node gzip measurements of the production build, in bytes.

| Asset | Milestone 8 baseline | Milestone 9 |
| --- | ---: | ---: |
| HTML | 279 | 289 |
| Initial JavaScript | 74,343 | 75,333 |
| Initial CSS | 3,420 | 4,930 |
| Total initial application assets | 78,042 | 80,552 |
| Lazy platform | 4,834 | 4,837 |
| Lazy organization | 7,520 | 6,072 |
| Lazy farm workspace | — | 3,998 |
| Shared farm forms and interface primitives | — | 3,268 |

A fresh authenticated farm open in disposable Chrome requested the entry JavaScript, CSS, farm workspace and shared farm form chunks. Summing the same assets and the HTML in the current build gives 87,818 gzip bytes. The platform and organization chunks load when their respective workspaces are opened. The two existing Lucide module-directive warnings still appear. These asset measurements do not establish production latency or capacity.

### Milestone 10 field management

The tenant router serves list, create, detail and edit under `/api/v1/organizations/:organizationId/farms/:farmId/fields`. A `summary` endpoint returns exact decimal strings for declared and registered area. Confirmed POST actions on an individual field handle archive, restore and permanent deletion. Lists use bounded pagination. Create uses a caller-generated request ID and subsequent mutations require the current revision.

The backend uses the existing tenant session, CSRF and mutation rate limits. The database checks current tenant authority again and writes the field and its audit event atomically. The farm module registry exposes Fields under More → Masters, with Add field inside Fields and the authorized summary on Home. The summary and field screens load separately, and the shared form loads when needed.

The production build totals 81,741 gzip bytes for the initial HTML, JavaScript and CSS. A fresh authenticated farm Home open requests 88,412 gzip bytes including HTML and the field summary, within the 90 KB target. The field summary is 522 bytes, the field workspace is 2,234 bytes, and its shared form page is 1,329 bytes.

### Milestone 11 crop management

The unified Add Crop form uses the farm-scoped cultivation API for crop name suggestions and atomic registration. The farmer interface keeps crop master maintenance inside Add Crop and preserves the standalone Fields master. The crop workspace and its Home summary load separately. The cultivation ID remains the internal reference for future crop-specific daily entries, alongside General Farm attribution.

## Future IoT boundary

Irrigation automation may use ESP32, MQTT, and LoRaWAN. Keep integration modular and distinguish live state, critical events, and historical telemetry. Define retention for routine telemetry and keep hardware safety independent of cloud connectivity. IoT implementation is deferred.

Offline synchronization and hosting remain open. Paid services require explicit approval.
