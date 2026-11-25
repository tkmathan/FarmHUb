# Architecture

## Approved stack and boundaries

Use React, Vite, JavaScript, Tailwind CSS, PostCSS, and Lucide React for the frontend. Use Node.js, Express, and PostgreSQL for the backend. Use npm, Git, and GitHub for development. Any additional dependency or framework requires justification and approval.

Use a modular monolith with stateless REST APIs and one shared PostgreSQL database. Centralize input validation and error handling. Pool database connections and use parameterized SQL. Authenticate and authorize every protected operation on the backend, including organization and farm scope for users with multiple memberships. Keep operational and analytical workloads logically separate within the shared architecture.

Validate all external input. Apply least privilege and use secure password hashing if password authentication is adopted. Design and test defenses against SQL injection, XSS, CSRF, and cross-tenant disclosure. Exclude credentials and sensitive data from logs. Track environment variable templates containing placeholders only.

Use route-based lazy loading and reusable components. Prefer native browser APIs, React built-in state, system fonts, and CSS or SVG for simple animations. Minimize bundle size, requests, and avoidable re-renders. Paginate large datasets, bound queries, avoid N+1 access patterns, and index for actual query patterns. Use continuous polling only where operationally necessary. Measure before optimizing. Microservices, Kubernetes, Redis, Redux, GraphQL, and heavy UI frameworks require demonstrated need and approval.

## Provisional performance targets

These are targets. Measurements are pending implementation.

| Metric | Target |
| --- | --- |
| Initial compressed JavaScript | ≤ 150 KB |
| Initial compressed CSS | ≤ 25 KB |
| Initial application transfer | ≤ 300 KB |
| Largest Contentful Paint | ≤ 2.5 seconds at p75 |
| Interaction to Next Paint | ≤ 200 milliseconds at p75 |
| Typical API response time | < 300 milliseconds at p95, excluding cold starts |

## Proposed repository layout

Create directories as implementation requires them. Reserve `apps/analytics/` and `packages/shared/` for future work.

```text
farmdesk/
  apps/
    mobile/
  backend/
  database/
    migrations/
    seeds/
  docs/
  AGENTS.md
  README.md
  .gitignore
```

## Future IoT boundary

Irrigation automation may use ESP32, MQTT, and LoRaWAN. Keep integration modular and distinguish live state, critical events, and historical telemetry. Define retention for routine telemetry and keep hardware safety independent of cloud connectivity. IoT implementation is deferred.

Authentication and session design, offline synchronization, and hosting remain open. Paid services require explicit approval.
