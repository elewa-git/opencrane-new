# Dialogs and menus

People can review a change or open the computer viewer without losing their
place on the page. On closing a dialog, focus returns to its opening control.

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

[Live view](../../features/computers/live-view/README.md) opens a sheet.
[Spending](../../features/models/spending/README.md) uses a drawer to review changes.
[Organisation pages](../../features/organisation/README.md) use the phone menu.
Panels share [control styles](../controls.css) with chat attachments.

## How to run or test it

Run the [dialog tests](overlay/overlay.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/elements/dialogs/overlay/overlay.spec.ts'
```
