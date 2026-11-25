# Roadmap

## Milestone 6 · Authentication

The mobile authentication flows and controlled database operations were verified in isolation. Migration `0004` was applied to the Singapore development branch with approval. The operator bootstrapped the first platform administrator, and live sign-in, refresh and logout passed. Platform administrators without tenant memberships saw Access pending after bootstrap.

## Current milestone · Platform administration

The protected workspace, organization onboarding and suspension, user lifecycle, invitations, scoped recovery and audit review are implemented for isolated verification. Migration `0005` was applied to the Singapore development branch with approval. The repeat run applied no pending migrations.

Live verification confirmed platform navigation, audited organization onboarding and owner acceptance, and audited suspension and reactivation. The first development organization remains active with the same owner, one active membership, and zero farms. Runtime restrictions and RLS were verified on Neon. The suspended-state access probe was verified in isolation. Native sharing on a physical device remains pending.

## Proposed Phase 1 sequence · Mobile operations

1. Approve the first operational workflow, required data and summary, organization and farm roles, and offline behavior.
2. Approve entity relationships and design authentication, tenant authorization, and the initial migration around that workflow.
3. Implement the workflow end to end using the mobile PWA and shared backend. Verify tenant isolation, mobile usability, error states, and behavior under unreliable connectivity.
4. Measure bundle, rendering, and API performance against the provisional targets. Verify backup and restore procedures before relying on the system for farm records.

## Deferred work

Phase 2 adds the separate desktop analytics app on the shared backend and database. Irrigation automation is a future integration with its own scope and safety requirements.
