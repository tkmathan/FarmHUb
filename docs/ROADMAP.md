# Roadmap

## Milestone 6 · Authentication

The mobile authentication flows and controlled database operations were verified in isolation. Migration `0004` was applied to the Singapore development branch with approval. The operator bootstrapped the first platform administrator, and live sign-in, refresh and logout passed. Platform administrators without tenant memberships saw Access pending after bootstrap.

## Milestone 7 · Platform administration

The protected workspace, organization onboarding and suspension, user lifecycle, invitations, scoped recovery and audit review are implemented for isolated verification. Migration `0005` was applied to the Singapore development branch with approval. The repeat run applied no pending migrations.

Live verification confirmed platform navigation, audited organization onboarding and owner acceptance, and audited suspension and reactivation. The first development organization remains active with the same owner, one active membership, and zero farms. Runtime restrictions and RLS were verified on Neon. The suspended-state access probe was verified in isolation. Native sharing on a physical device remains pending.

## Milestone 8 · Organization and farm management

**Complete.** The operator approved closure on November 26, 2026.

The workspace covers organization profiles, farm and archive management, organization roles, team assignments, employee onboarding, recovery, and tenant audit. Migration `0006` was applied with approval to the Singapore development branch named `production`. Six migrations are applied and zero are pending. Post-apply checks confirmed preserved records, restricted runtime access, RLS, and live health and readiness. The authenticated owner walkthrough passed, and the operator created the first development farm. Canonical area, the creation audit event, adaptive single-farm entry, session persistence and owner administration navigation were verified.

Land-area summaries use two-decimal formatting while preserving canonical area on unchanged edits. Windows local and private Wi-Fi startup commands passed host-side verification. The operator confirmed physical-phone access, sign-in, and session persistence after refresh. The platform-only browser session reached platform administration and received a tenant-access denial for the farm workspace.

The existing employee accepted an invitation under Organization member. After deactivation and reactivation, the same membership and its sole Arudhra Farms assignment are active under Farm Viewer with only Read farm profile. Role and assignment audit events were verified. The live owner platform request was denied. The separate employee browser walkthrough verified direct farm entry, refresh, the read-only farm profile, and denial of organization and platform administration. Remaining release-readiness work is recorded in [Decisions](DECISIONS.md#remaining-technical-debt).

## Milestone 9 · Mobile design system and navigation

**Complete.** The operator formally approved closure on November 26, 2026, with the recorded verification limitations and outstanding technical debt.

The farm operations shell adds permission-aware navigation and shared interaction patterns. Agricultural modules and operational permissions remain outside this milestone. The operator confirmed all 13 physical Android acceptance checks passed.

Final verification recorded eight passing repository tests, disposable Chrome and PostgreSQL regressions, a successful production build, zero known npm vulnerabilities, and six checksum-matched live migrations with zero pending. Read-only Neon checks confirmed the expected farm, membership and permissions. Initial production assets total 80,552 gzip bytes and the authenticated farm path totals 87,818 gzip bytes. Automatic Windows LAN adapter selection, full accessibility verification, and device edge-case coverage remain pending. See [final verification](DECISIONS.md#milestone-9-final-verification) and [remaining technical debt](DECISIONS.md#remaining-technical-debt).

## Milestone 10 · Basic field management

**Complete.** The operator approved formal closure on November 27, 2026, after all three physical Android navigation checks passed.

The milestone delivers single-level field management under More → Masters, declared-area reconciliation and permission-aware actions. Singapore Neon development has seven checksum-matched migrations and zero pending. The simplified scope supports essential operations first and adds no software expenditure.

## Milestone 11 · Basic crop management

**Complete.** The operator approved formal closure on November 27, 2026, after all five final physical Android Crop Masters checks passed.

The unified Add Crop flow starts in More → Masters → Crop Masters. It selects or registers a field and reuses or creates the organization-wide crop name in one save. Crop Masters supports viewing, editing, archiving and restoration. Operations shows active crops and Records shows previous crops. Singapore Neon development has nine checksum-matched migrations and zero pending.

## Proposed Phase 1 sequence · Mobile operations

1. Confirm the next milestone's workflow, required data, summaries and organization and farm permissions.
2. Reuse the existing authentication, tenant authorization and migration workflow. Escalate decisions that meet the approval criteria in [AGENTS.md](../AGENTS.md).
3. Implement the workflow end to end using the mobile PWA and shared backend. Verify tenant isolation, mobile usability, error states, and behavior under unreliable connectivity.
4. Measure bundle, rendering, and API performance against the provisional targets. Verify backup and restore procedures before relying on the system for farm records.

## Deferred work

Phase 2 adds the separate desktop analytics app on the shared backend and database. Irrigation automation is a future integration with its own scope and safety requirements.

Deferred field enhancements include GPS coordinates, boundary mapping, walking GPS recording, Leaflet and map tiles, GeoJSON and PostGIS, soil classification, survey numbers, field codes, irrigation methods, lease agreements, land usage classification, field subdivisions and advanced reports.

Advanced crop work includes a variety master, plant counts and spacing, calendars, growth stages, expected yield, rotation, fertilizer schedules, crop health, harvest and profitability reporting.
