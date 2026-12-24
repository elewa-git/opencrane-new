# Dialog focus and dismissal

Opening a panel should move focus into it. Closing it should return the
member to a control they can still use.

## What it is responsible for

Keep Tab inside the active dialog. Close nested dialogs first, then
return focus to the opening control, a parent title or the page heading.

## Main files

The [overlay directive](overlay.ts) connects the browser’s dialog events
to the panel. [Keyboard actions](dialog-key.ts) keep dialog and menu
navigation consistent. The [shared styles](overlay.css) size the header, actions
and touch targets.

## How it connects

[Drawers and sheets](../README.md) share one panel template.
The [navigation menu](../menu/README.md) also uses the directive but
handles arrow keys itself.

## How to run or test it

Run the [dialog tests](overlay.spec.ts) with the
[panel checks](../README.md#how-to-run-or-test-it). Include closing a
parent while a computer viewer is open.
