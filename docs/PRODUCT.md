# Product

## Approved requirements

FarmHub is a multi-tenant agricultural SaaS platform targeting at least 1,000 farms. Users can belong to multiple farms. Access is governed at the organization and farm levels. Development has zero additional budget.

Prioritize a usable farm operations application. Deliver essential workflows in the existing milestone order and add advanced capabilities incrementally as they become necessary.

### Tenancy, farms and language

- Use organization-based tenancy for individual farmers, multi-farm owners and agricultural companies. Every organization has one structural owner and may have multiple administrators.
- Users may access multiple authorized organizations and hold a different role in each organization. Each organization's role applies across that employee's assigned farms. Owners inherit access to all current and future farms in their organization.
- Worker login accounts are optional. A future labour module will track workers independently of login identities.
- Farms may include owned, leased and managed land. Farm area is optional and manually declared. Calculated plot area and individual parcel tenure are future work. Authorized users can read archived farms through historical selection. Suspension blocks all tenant access to that organization.
- The application is English-only.

### Authentication and registration

- Farm owners and employees sign in with their mobile number and password.
- Registration is invitation-only and uses secure, single-use links. Public registration is disabled.
- Users may have multiple device sessions, each with a maximum absolute duration of 30 days from creation.
- Invitations expire after seven days. Password recovery is scoped to authorized administrators, with identity verification. SMS OTP and external authentication providers are out of scope.
- Worker login accounts are optional.
- Users may access multiple authorized farms. Immutable global templates are the starting point for customizable organization-specific roles.
- Authentication and onboarding must fit the zero additional spending constraint. Paid authentication services are prohibited.

See [Architecture](ARCHITECTURE.md#authentication) for authentication and session behavior.

### Platform administration

Platform administrators manage organization onboarding, suspension, user status, invitations, scoped recovery and audit review in a protected mobile workspace. A pending organization activates through its intended owner's invitation acceptance. Each active organization has one owner. Owners manage their own farms. Suspension preserves data and blocks tenant access while leaving other active organizations available. Platform administrators have limited profile and aggregate access. Impersonation, platform role assignment and permanent organization deletion are excluded.

### Phase 1 · Mobile operations

Deliver a mobile-first PWA for fast daily data entry and minimal operational summaries. Optimize for affordable Android devices, unreliable connectivity, low bandwidth, one-handed use, and outdoor readability. Extensive analytics and complex reporting are outside Phase 1 scope.

The operations workspace keeps the current farm as the Home heading. Bottom navigation offers Home, Operations, Add, Records and More. It shows available capabilities, leaves Add visibly disabled when no entry action is available, and keeps farm switching in More. Each farm switch opens the newly selected farm on Home.

### Basic field management

Milestone 10 delivers essential operational functionality first, with advanced enhancements deferred. Each single-level field belongs to one farm and records a name, positive declared area, measurement unit, Owned, Leased or Managed tenure, and optional notes. The farm's preferred unit is the default. Active names are unique within the farm regardless of letter case.

Authorized users can add, browse, view, edit, archive and restore fields. Permanent deletion requires an authorized user, prior archiving, explicit confirmation and no linked records. Home shows the farm's declared area, the sum of active field areas and the active field count. An overage displays a warning and registration can continue. Unknown farm area stays unknown.

Farm master menus live under More → Masters. Add field belongs inside Fields. The central Add menu is reserved for daily entries.

### Basic crop management

Use More → Masters → Crop Masters → Add Crop to enter a crop and select or register its field. Registered names are suggested across organization farms. New crops require a sowing or planting date. Existing crops can leave that date blank. Either can have an expected harvest date, and perennial crops can remain active indefinitely.

Ordinary intercrop overlap stays out of combined main crop totals. Warn when an individual crop or the combined active main crop area exceeds the field declaration. Completed and discontinued crops appear under Records → Previous crops.

Future labour, inventory, finance, tasks, crop health and harvest workflows must support attribution to an individual crop record or to **General Farm**. These modules are deferred.

### Proposed first usable release

The original FarmDesk application is the functional and usability reference. The proposed initial release objective is parity with its essential daily workflows through the current FarmHub architecture. Attendance, Payments, Sales and Expenses are the primary daily actions. Schedule Task and Log Crop Health are important operational shortcuts. Upcoming tasks can be filtered to seven or thirty days. Task actions include Done, Skip and Postpone/Edit.

Attendance should support one-tap Present, Half Day and Absent choices, with Previous day, Next day and Today navigation. Forms should adapt fields to context, offer simple native date selection with a Today shortcut, and minimize typing. The FarmHub tagline is **Made by a Farmer, For Farmers**. This objective does not change the milestone sequence. Milestone 9 prepares shared interface patterns, and agricultural workflows appear when implemented and authorized.

### Phase 2 · Desktop analytics

A separate desktop-first app will support advanced reporting, financial analysis, historical trends, and multi-farm comparisons. Both apps will share the backend, database, authentication, and business logic. Phase 2 is deferred.

## Open questions

- Which daily workflows, fields, validation rules, and summaries belong in the first release?
- Which role permissions should govern the first operational records?
- Which workflows must work offline, and how should pending submissions, retries, and conflicts behave?
