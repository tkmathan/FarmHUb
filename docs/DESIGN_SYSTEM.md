# Design system

## Approved mobile standards

- Start with responsive layouts for affordable Android devices. Keep common actions within easy reach for one-handed operation and provide accessible touch targets.
- Use clear typography, system fonts, and high contrast for outdoor readability. Keep layouts uncluttered and navigation consistent.
- Reuse forms, buttons, and cards. Use Lucide React for icons and include accessible names for icon-only controls.
- Show clear loading, empty, error, and offline states. Make submission status clear when a workflow can continue without a connection.
- Keep reporting minimal and movement restrained. Use CSS or SVG for simple animations where they help convey state.

## Product name

Use **FarmHub** in user-facing copy, browser titles, metadata, and accessible names. Reuse the frontend application name constant in components.

## Authentication screens

Use a high-contrast dark green accent, system fonts and large touch targets. Authentication screens use labeled mobile and password fields, display a password visibility toggle, and communicate loading, invalid links, errors and session expiry. The workspace selector lists only workspaces returned by authenticated access checks. An account without a workspace sees access pending and retains sign-out controls.

Invitation and reset links are captured from URL fragments and cleared from the visible address. Password assistance directs the user to an authorized administrator. No password or token goes into browser storage.

## Platform administration

Use the existing green accent and system fonts. Place platform navigation in Home, Organizations, Users and More. More links to invitations, recovery, audit and account settings. Present lists as mobile cards with filters, bounded pagination and readable status. Distinguish the platform workspace from tenant workspaces. Require visible confirmation for sensitive changes and keep one-time links only in the issuance view.

## Organization workspace

Reuse the green accent, forms, mobile cards, system fonts, and visible confirmation controls. Organization navigation uses Home, Farms, Team and More. Show navigation relevant to current access and keep account settings, sign-out, and workspace switching available. Owners with no farms land on the organization overview with an Add a farm action. A single active farm opens directly and multiple active farms lead to a selector. Historical selection is explicit and archived farm details show a read-only indicator. Use labeled inputs for optional declared area and coordinates, and leave unknown area blank.

Show a newly issued employee invitation or recovery link with the intended mobile number, exact expiry, and a private-sharing warning. Provide explicit copy and native share actions with manual selection as a fallback. The recovery warning explains that possession of a valid link may allow a password reset. Keep the link in component memory and clear it when the issuer dismisses the link or leaves the screen.

## Pending design

Colors, typography scale, and navigation patterns need review. Define offline state copy and interaction against the approved workflows and synchronization behavior. Check the resulting screens on representative Android devices, including with limited bandwidth.
