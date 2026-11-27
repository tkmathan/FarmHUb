# FarmHub

FarmHub is a new multi-tenant agricultural SaaS platform designed for at least 1,000 farms. Phase 1 is a mobile-first progressive web app for daily farm operations. Phase 2 is a separate desktop-first analytics app that will share the backend, database, authentication, and business logic.

The repository contains the mobile and API foundation. Development uses Windows 11, VS Code, Codex, GitHub, and npm with zero additional development budget. Priorities are simplicity, performance, maintainability, security, and low infrastructure costs.

## Local development

Use Node.js 24.10+ and npm 10+. Authentication uses Node's native asynchronous Argon2id. Run commands from the repository root. On Windows PowerShell, use `npm.cmd` in place of `npm` if script execution policy blocks `npm.ps1`.

Run `npm run dev` to start the backend and mobile frontend together with labeled output. Open the printed local URL. Ctrl+C stops both processes. If `npm.cmd` on Windows asks whether to terminate the batch job, answer Y. The individual startup commands below remain available. Set `FARMDESK_DEV_API_PORT` and `FARMDESK_DEV_WEB_PORT` if the defaults are occupied.

### Private Wi-Fi development

Run `npm run dev:lan` from the root. On Windows, the launcher binds Vite to the best active physical adapter with a private IPv4 address, preferring Wi-Fi over Ethernet. If several addresses have equal priority, select a numbered adapter in the terminal or set an explicit override in PowerShell, for example `$env:FARMDESK_LAN_HOST = '192.168.1.25'` using your own address. A non-interactive session requires the override for ties. If Windows adapter metadata is unavailable, identify your trusted adapter before setting the override. The launcher checks that the address belongs to the local machine.

Open the printed URL on a phone connected to the same trusted private network. The API listens on loopback and Vite proxies `/api`. If Windows Firewall blocks the connection, scope any manually approved rule to the selected port, Private profile and local subnet. Keep Public firewall access and router port forwarding disabled. The launcher sets the printed URL as the canonical `AUTH_ORIGIN` for links and preserves Origin and CSRF checks. LAN HTTP is unencrypted and mobile browsers may restrict secure-context features.

### Protected remote mobile testing

Download the current official Windows `cloudflared` executable, verify the release SHA-256, and put the directory containing `cloudflared.exe` on PATH. Use 2026.11.0 or later with the Cloudflare Access security fix. The launcher checks both `cloudflared --version` and `cloudflared tunnel --help` for `--allowed-mail`. Protected Quick Tunnels require no Cloudflare account or domain. [Cloudflare downloads](https://developers.cloudflare.com/tunnel/downloads/) · [Quick Tunnel email protection](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) · [Release notes](https://github.com/cloudflare/cloudflared/blob/master/RELEASE_NOTES)

Run `npm run dev:tunnel` and enter the allowed email privately when prompted. For optional persistence, put `FARMDESK_TUNNEL_EMAIL=developer@example.com` in the ignored root `.env.local`, replacing the example with the exact allowed address. A shell environment value takes precedence. Leave the shell's `AUTH_ORIGIN` unset so the launcher can set it from Cloudflare's generated origin. Enter PINs and FarmHub passwords only in the browser.

The launcher builds a production preview and prints its HTTPS URL after the protected connection and local readiness checks succeed. Keep the laptop powered on and connected. Quick Tunnels have no uptime guarantee and each restart generates a new URL. Preview changes require a restart and rebuild. Invitation and recovery links generated during the session use that temporary origin and become unavailable after shutdown. Ctrl+C stops the owned processes and removes the temporary build. Production hosting and hardening are separate work.

To accept on Android, turn off Wi-Fi and open the printed URL over mobile data in a fresh browser profile. Confirm Cloudflare requires email authentication and denies an address outside the allowlist. Privately complete the allowed email PIN, then sign in to FarmHub. Check Arudhra Farms and its 15.37 acres, the bottom navigation, farm profile, session retention after refresh, and logout. Use developer tools to verify the session cookie's Secure, HttpOnly, SameSite=Lax and host-only attributes without copying its value. Check the HTTPS secure context and confirm a fresh browser session requires Cloudflare authentication again. Stop the launcher and confirm the URL is unavailable. Use existing app features for sharing or geolocation checks.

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

The existing Singapore Neon branch named `production` is FarmHub's development database. Routine non-destructive migrations have standing approval after disposable PostgreSQL validation and target, checksum, and status checks. See the [migration workflow](docs/DATABASE.md#migration-workflow) for approval boundaries.

`GET /api/v1/health` reports process liveness. `GET /api/v1/ready` checks PostgreSQL on demand and returns `503` when the database is unavailable. Neon can wake from idle on the first request. The mobile app calls the liveness endpoint.

## Authentication

With the combined launcher, open the printed origin, which defaults to `http://localhost:5173` in local mode. For separate frontend and backend commands, set `AUTH_ORIGIN` in the backend environment if using a different loopback port. Production requires a canonical HTTPS origin. The frontend uses same-origin API requests through the Vite proxy.

Authentication requires migration `0004_authentication_access.sql`. Mobile login, invitation acceptance and password reset use the existing backend. Use the [bootstrap procedure](docs/DATABASE.md#first-platform-administrator) only with separate operator approval. Administrative link issuance is service-only.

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
