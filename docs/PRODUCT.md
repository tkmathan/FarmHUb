# Product

## Approved requirements

FarmDesk is a multi-tenant agricultural SaaS platform targeting at least 1,000 farms. Users can belong to multiple farms. Access is governed at the organization and farm levels. Development has zero additional budget.

### Phase 1 · Mobile operations

Deliver a mobile-first PWA for fast daily data entry and minimal operational summaries. Optimize for affordable Android devices, unreliable connectivity, low bandwidth, one-handed use, and outdoor readability. Extensive analytics and complex reporting are outside Phase 1 scope.

### Phase 2 · Desktop analytics

A separate desktop-first app will support advanced reporting, financial analysis, historical trends, and multi-farm comparisons. Both apps will share the backend, database, authentication, and business logic. Phase 2 is deferred.

## Open questions

- Which daily workflows, fields, validation rules, and summaries belong in the first release?
- How do organizations, farms, and user memberships relate? Which roles may view or change data?
- Which workflows must work offline, and how should pending submissions, retries, and conflicts behave?
