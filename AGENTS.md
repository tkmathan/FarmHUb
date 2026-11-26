# FarmHub engineering instructions

- Use **FarmHub** as the official product name in all new user-facing interfaces, metadata, accessibility labels, and messages. FarmDesk is a legacy internal technical identifier. Preserve existing technical identifiers, migration history, and completed decision records.

- Recheck current platform authority inside the database for every platform operation. Keep platform and tenant authority separate, and preserve suspension checks and atomic audit records.
- Resolve tenant permissions from the current organization role on each protected request. Farm membership grants access to an assigned farm and never assigns a second role. Structural owners inherit access to their organization's farms. Keep archived-farm writes behind the explicit restoration path and serialize lifecycle changes with protected tenant mutations.
- Read this file and the relevant project docs before editing. Inspect existing files, work on one approved task at a time, and keep changes scoped to that task.
- Use the approved stack in [ARCHITECTURE.md](docs/ARCHITECTURE.md). Explain major architectural changes before implementation. Get approval before introducing dependencies, changing the stack, or adding paid services.
- Follow [PRODUCT.md](docs/PRODUCT.md) and [ROADMAP.md](docs/ROADMAP.md) for scope. Get clarification on missing business rules before implementing them.
- Enforce backend authentication, organization and farm authorization, input validation, and least privilege. Use parameterized SQL and protect credentials and sensitive log data. Follow [DATABASE.md](docs/DATABASE.md).
- Follow [DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) for mobile behavior. Keep bundles and requests small and measure performance against the architecture targets.
- Register shipped farm capabilities centrally. Keep future modules out of navigation until their destinations and authorization checks exist. Preserve farm-scoped state isolation on navigation and switching.
- Verify changes and test affected security boundaries. Record significant decisions in [DECISIONS.md](docs/DECISIONS.md). Report verification, assumptions, errors, blockers, and incomplete work.
- Commit, push, or deploy only with approval.
