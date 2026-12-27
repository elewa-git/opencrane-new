# Dialog focus and dismissal

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Shared controls](../../README.md) › [Dialogs and menus](../README.md) › Dialog focus and dismissal

**Reviewing a change on a page**

Open a panel → **Keep the keyboard inside it** → Return to a usable control

A person using a keyboard can get lost if focus stays behind an open panel. This part moves
focus into the panel and keeps the Tab key there. When the panel closes, it finds a sensible
place for the person to continue.

## What it is responsible for

Keep Tab inside the active dialog. Close nested dialogs first, then
return focus to the opening control, a parent title or the page heading.

## Main files

The [overlay directive](overlay.ts) connects the browser’s dialog events
to the panel. [Keyboard actions](dialog-key.ts) keep dialog and menu
navigation consistent. The [shared styles](overlay.css) size the header, actions
and touch targets.

## How it connects

Drawers, sheets and the navigation menu all use this behaviour, although the menu handles
arrow keys itself.

[Drawers and sheets](../README.md) share one panel template.
The [navigation menu](../menu/README.md) also uses the directive but
handles arrow keys itself.

### Business logic

```mermaid
flowchart TD
  decision{"Is the opening control still usable?"} -->|Yes| yesPath["Return focus to it"]
  decision -->|No| noPath["Use a parent title or page heading"]
```

- Nested dialogs close before the panel beneath them.
- Focus returns to the opening control, a parent title or the page heading, so the member
  lands on something they can still use.

## How to run or test it

Run the [dialog tests](overlay.spec.ts) with the
[panel checks](../README.md#how-to-run-or-test-it). Include closing a
parent while a computer viewer is open.
