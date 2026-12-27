# Dialogs and menus

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Shared controls](../README.md) › Dialogs and menus

**Reviewing a change on a page**

Choose an action → **Review it in a panel** → Return to the same place

Someone reviewing a spending change needs to see the details without losing their place.
These panels open over the page and keep keyboard focus inside. Closing one returns focus to
the control that opened it, or to a sensible place nearby if that control is no longer
usable.

## What it is responsible for

Keep keyboard focus inside the active panel. Allow a second dialog to open
over the first. Skip controls in that second dialog when navigating a menu
with the arrow keys. The calling page decides when to open or close each panel.

## Main files

The [panel component](overlay-panel.component.ts) serves both the side drawer
and modal sheet. Its [template](overlay-panel.component.html) places the body
and footer in the same order for each. [Panel styles](overlay-panel.component.css)
use the host element to choose between the two layouts.
The [navigation menu](menu/README.md) has its own template.
All three use the [overlay directive](overlay/README.md) to manage keyboard focus.

## How it connects

Live view opens a sheet, Spending uses a drawer for changes, and organisation pages use the
phone menu.

[Live view](../../features/computers/live-view/README.md) opens a sheet.
[Spending](../../features/models/spending/README.md) uses a drawer to review changes.
[Organisation pages](../../features/organisation/README.md) use the phone menu.
Panels share [control styles](../controls.css) with chat attachments.

### Business logic

- The calling page decides when each panel opens and closes.
- A second dialog may open over the first.
- Arrow keys in a menu skip any controls that belong to a second dialog.

## How to run or test it

Run the [dialog tests](overlay/overlay.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/elements/dialogs/overlay/overlay.spec.ts'
```
