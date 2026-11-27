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

## Farm operations workspace

The light-only farm shell uses a 32 rem centered width, system fonts, 16 px content padding and a fixed five-position navigation bar. The shell uses dynamic viewport height and inset padding. The current farm is the Home heading, with FarmHub visually secondary. Other pages retain the farm name as context. Home, Operations, Records and More use active-page semantics. Add is a disabled action when no allowed entries exist.

The farm palette uses primary #176B43, dark primary #105234, light primary #EAF4ED, background #F4F6F4, surface #FFFFFF, text #17221B and secondary text #59645B. Control boundaries use #738377, errors use #B91C1C, and the focus outline uses #1D4ED8. Static separators use #DCE3DD. Fields and primary controls use a 48 px minimum height, with 8 px controls and 12 px cards. Numeric summaries use tabular figures and the shared land-area formatter. Archived farms display a text read-only status.

Use native labeled fields and controls. Associate help and validation with the relevant field. Keep full-screen forms scrollable and leave space for the keyboard. Disable repeated submission while saving, preserve values after errors, and confirm before discarding changed values. Save and Add Another is for suitable repetitive forms. It waits for success, resets record fields, restores explicitly safe defaults, advances the caller's request identity and focuses the first field.

Use a native modal bottom sheet for short action lists. Provide a heading and close control. Support Escape and browser Back, contain scrolling, and restore focus to the trigger. Use inline error and retry states, distinct from empty states. Keep operations and records empty until an authorized production module exists.

### Daily workflow patterns

Put all master data under **More → Masters**, with management actions inside each master screen. Reserve the central **+** menu for daily entries.

Keep internal database relationships out of the farmer interface. Where practical, let farmers select or register the information they need inside the entry flow.

Use large two-column action cards with labeled module icons on subtle colour-coded backgrounds. Reserve these surfaces for shipped, authorized actions. Use grouped one-tap choices for attendance and task filters, with a visible selected state and accessible text labels. Upcoming task filters offer seven and thirty days. Keep Done, Skip and Postpone/Edit easy to distinguish. Reserve destructive colour for genuinely destructive actions.

Use a native date field and Previous day, Today and Next day controls where daily records need them. Supply Today from the relevant business date context. Show only context-relevant fields, favor selection over typing, and use a consistent primary Save treatment. Use dimmed modal overlays without background blur. Keep readable labels, accessible contrast, and 48 px minimum touch targets.

## Pending design

Define offline state copy and interaction against the approved workflows and synchronization behavior. Check the resulting screens on representative Android devices, including with limited bandwidth.
