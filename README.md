# FarmHub

FarmHub is a new multi-tenant agricultural SaaS platform designed for at least 1,000 farms. Phase 1 is a mobile-first progressive web app for daily farm operations. Phase 2 is a separate desktop-first analytics app that will share the backend, database, authentication, and business logic.

The repository contains the mobile and API foundation. Development uses Windows 11, VS Code, Codex, GitHub, and npm with zero additional development budget. Priorities are simplicity, performance, maintainability, security, and low infrastructure costs.

## Local development

Use Node.js 24.10+ and npm 10+. Authentication uses Node's native asynchronous Argon2id. Run commands from the repository root. On Windows PowerShell, use `npm.cmd` in place of `npm` if script execution policy blocks `npm.ps1`.

Run `npm run dev` to start the backend and mobile frontend together with labeled output. Open the printed local URL. Ctrl+C stops both processes. If `npm.cmd` on Windows asks whether to terminate the batch job, answer Y. The individual startup commands below remain available. Set `FARMDESK_DEV_API_PORT` and `FARMDESK_DEV_WEB_PORT` if the defaults are occupied.

### Private Wi-Fi development

Run `npm run dev:lan` from the root. If several private IPv4 addresses are available, set `FARMDESK_LAN_HOST` to the address of the Wi-Fi adapter in the current PowerShell session, then rerun the command. Open the printed LAN URL on a phone using the same trusted private Wi-Fi. The API listens only on loopback and Vite proxies `/api`. Permit the Vite port through Windows Firewall for the Private profile and local subnet only. Keep Public firewall access and router port forwarding disabled.

The launcher sets an explicit canonical `AUTH_ORIGIN` used for invitation and recovery links. The LAN mode additionally permits the exact printed loopback origin for local development requests. If supplying `AUTH_ORIGIN` yourself, use the printed canonical origin. Origin and CSRF validation remain required. LAN HTTP is unencrypted and intended for trusted development networks. Mobile browsers may restrict geolocation, clipboard writes, native sharing, and service workers on this address. Use manual link copy if needed. Use production HTTPS for secure-context features and production authentication.

```sh
npm ci
```

Start the backend and mobile app in two terminals.

| Terminal | Command | Local address |
| --- | --- | --- |
| Backend | `npm run dev:backend` | `http://127.0.0.1:3000/api/v1/health` |
| Mobile | `npm run dev:mobile` | `http://localhost:5173` |

The backend reads an optional `backend/.env`. Use `backend/.env.example` as the template. The health endpoint checks API availability and works without PostgreSQL. If you change the backend port, set `FARMDESK_API_TARGET` in the mobile terminal to the backend origin before starting Vite. Vite proxies `/api` during development. A separate production setup must route same-origin `/api` requests to the backend.

Run `npm run build:mobile` to write the frontend build to `apps/mobile/dist/`. Run `npm install` from the root when updating dependencies so both workspaces use the single root lockfile.

## Development database

FarmHub uses Neon PostgreSQL in Singapore. Keep the pooled runtime URL in `backend/.env` and the privileged direct URL and target settings in `backend/.env.migrations`. Keep both files local and use the restricted `farmdesk_app` role for runtime. See the administrator setup and target verification steps in [Database](docs/DATABASE.md#development-database).

| Command | Purpose |
| --- | --- |
| `npm run db:check` | Verify pooled TLS connectivity, database identity and role privileges |
| `npm run db:check -- --transactions` | Check pooled transactions without creating tables |
| `node --env-file=backend/.env --env-file=backend/.env.migrations backend/scripts/check-database.js --direct` | Verify the direct connection and compare targets |
| `node --env-file=backend/.env.migrations backend/scripts/migrations.js status` | Read configured migration state |
| `node --env-file=backend/.env --env-file=backend/.env.migrations backend/scripts/migrations.js migrate` | Apply pending SQL to an approved target |

Milestone 5 schema changes must be verified on an [isolated Neon branch](docs/DATABASE.md#migration-sequence-and-isolated-verification) before applying them to main development.

`GET /api/v1/health` reports process liveness. `GET /api/v1/ready` checks PostgreSQL on demand and returns `503` when the database is unavailable. Neon can wake from idle on the first request. The mobile app calls the liveness endpoint.

## Authentication

Open the mobile frontend on `http://localhost:5173` or `http://127.0.0.1:5173`. Set `AUTH_ORIGIN` in the backend environment if using a different loopback port. Production requires a canonical HTTPS origin. The frontend uses same-origin API requests through the Vite proxy.

Authentication requires migration `0004_authentication_access.sql`. Apply it to main development only after explicit approval. Mobile login, invitation acceptance and password reset use the existing backend. Use the [bootstrap procedure](docs/DATABASE.md#first-platform-administrator) only with separate operator approval. Administrative link issuance is service-only.

## Platform administration

Platform administrators use the protected workspace in the mobile app. Migration `0005_platform_operations.sql` is required for platform access. Migration `0005` has been applied to the Singapore development branch. See the [platform API and workspace](docs/ARCHITECTURE.md#platform-workspace) and [database operations](docs/DATABASE.md#milestone-7-platform-operations).

## Organization and farm management

Milestone 8 adds a conditionally loaded organization workspace and the `/api/v1/organizations` API. Migration `0006_tenant_management.sql` is required to use this checkout with a database. It has been applied to the main Singapore development branch. Use a disposable PostgreSQL 18 database or an approved isolated Neon branch for write verification. See [tenant authority and routes](docs/ARCHITECTURE.md#organization-workspace) and [migration details](docs/DATABASE.md#milestone-8-tenant-management).

Set `AUTH_ORIGIN` explicitly before issuing employee invitation or tenant recovery links. For local testing, use the exact frontend origin you open in the browser, such as `http://localhost:5173`.

## Farm operations workspace

The farm workspace opens directly for a single accessible active farm. It provides Home, Operations, Add, Records and More. Use More for farm profile, authorized organization administration, account settings and switching when another workspace is available. Add becomes available when a shipped authorized operational entry action exists.

Run frontend unit tests with `node --test apps/mobile/src/*.test.js`. The [design system](docs/DESIGN_SYSTEM.md#farm-operations-workspace) and [architecture](docs/ARCHITECTURE.md#farm-operations-workspace) describe the shell and the module integration contract.

## Project documentation

| Document | Contents |
| --- | --- |
| [Engineering instructions](AGENTS.md) | Contributor rules and verification |
| [Product](docs/PRODUCT.md) | Product scope and requirements |
| [Architecture](docs/ARCHITECTURE.md) | Stack, boundaries, and performance targets |
| [Database](docs/DATABASE.md) | Tenant isolation, data integrity, and migration practices |
| [Design system](docs/DESIGN_SYSTEM.md) | Mobile usability and interface standards |
| [Roadmap](docs/ROADMAP.md) | Delivery sequence and approval points |
| [Decisions](docs/DECISIONS.md) | Approved direction, proposals, and open questions |
