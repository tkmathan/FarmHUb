# FarmDesk

FarmDesk is a new multi-tenant agricultural SaaS platform designed for at least 1,000 farms. Phase 1 is a mobile-first progressive web app for daily farm operations. Phase 2 is a separate desktop-first analytics app that will share the backend, database, authentication, and business logic.

The repository contains the mobile and API foundation. Development uses Windows 11, VS Code, Codex, GitHub, and npm with zero additional development budget. Priorities are simplicity, performance, maintainability, security, and low infrastructure costs.

## Local development

Use Node.js 22.21+ within the 22.x line or Node.js 24.10+, and npm 10+. Run commands from the repository root. On Windows PowerShell, use `npm.cmd` in place of `npm` if script execution policy blocks `npm.ps1`.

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

FarmDesk uses Neon PostgreSQL in Singapore. Keep the pooled runtime URL in `backend/.env` and the privileged direct URL and target settings in `backend/.env.migrations`. Keep both files local and use the restricted `farmdesk_app` role for runtime. See the administrator setup and target verification steps in [Database](docs/DATABASE.md#development-database).

| Command | Purpose |
| --- | --- |
| `npm run db:check` | Verify pooled TLS connectivity, database identity and role privileges |
| `npm run db:check -- --transactions` | Check pooled transactions without creating tables |
| `node --env-file=backend/.env --env-file=backend/.env.migrations backend/scripts/check-database.js --direct` | Verify the direct connection and compare targets |
| `node --env-file=backend/.env.migrations backend/scripts/migrations.js status` | Read configured migration state |
| `node --env-file=backend/.env --env-file=backend/.env.migrations backend/scripts/migrations.js migrate` | Apply pending SQL to an approved target |

Milestone 5 schema changes must be verified on an [isolated Neon branch](docs/DATABASE.md#migration-sequence-and-isolated-verification) before applying them to main development.

`GET /api/v1/health` reports process liveness. `GET /api/v1/ready` checks PostgreSQL on demand and returns `503` when the database is unavailable. Neon can wake from idle on the first request. The mobile app calls the liveness endpoint.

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
