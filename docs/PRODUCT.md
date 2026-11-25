# Product

## Approved requirements

FarmDesk is a multi-tenant agricultural SaaS platform targeting at least 1,000 farms. Users can belong to multiple farms. Access is governed at the organization and farm levels. Development has zero additional budget.

### Authentication and registration

- Farm owners and employees sign in with their mobile number and password.
- New owner registration requires a secure, single-use invitation link. Public registration is disabled.
- Password recovery is administrator-assisted.
- Sessions have a maximum absolute duration of 30 days from creation.
- Worker login accounts are optional.
- Users may access multiple authorized farms. Roles are predefined and their permissions are configurable.
- Authentication and onboarding must fit the zero additional spending constraint. Paid authentication services are prohibited.

See [Architecture](ARCHITECTURE.md#proposed-authentication-design) for implementation proposals pending final approval.

### Phase 1 · Mobile operations

Deliver a mobile-first PWA for fast daily data entry and minimal operational summaries. Optimize for affordable Android devices, unreliable connectivity, low bandwidth, one-handed use, and outdoor readability. Extensive analytics and complex reporting are outside Phase 1 scope.

### Phase 2 · Desktop analytics

A separate desktop-first app will support advanced reporting, financial analysis, historical trends, and multi-farm comparisons. Both apps will share the backend, database, authentication, and business logic. Phase 2 is deferred.

## Open questions

- Which daily workflows, fields, validation rules, and summaries belong in the first release?
- How do organizations, farms, and user memberships relate? Which roles may view or change data?
- Which workflows must work offline, and how should pending submissions, retries, and conflicts behave?
