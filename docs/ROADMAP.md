# Roadmap

## Current milestone · Application foundation

Scaffold the mobile welcome screen, local API and development proxy. Product scope and engineering standards are documented. Authentication and business workflows follow in later milestones.

## Proposed Phase 1 sequence · Mobile operations

1. Approve the first operational workflow, required data and summary, organization and farm roles, and offline behavior.
2. Approve entity relationships and design authentication, tenant authorization, and the initial migration around that workflow.
3. Implement the workflow end to end using the mobile PWA and shared backend. Verify tenant isolation, mobile usability, error states, and behavior under unreliable connectivity.
4. Measure bundle, rendering, and API performance against the provisional targets. Verify backup and restore procedures before relying on the system for farm records.

## Deferred work

Phase 2 adds the separate desktop analytics app on the shared backend and database. Irrigation automation is a future integration with its own scope and safety requirements.
