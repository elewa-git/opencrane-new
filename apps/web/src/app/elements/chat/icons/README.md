# Chat icons

Draw the small symbols on session controls, activity reports and approval messages.

## What it is responsible for

Keep the same symbol for an action across the transcript, menus and panel. Keep each
symbol hidden from screen readers so the control supplies the accessible name.

## Main files

- [Icon component](chat-icon.component.ts) draws the symbol requested by the enclosing control.
- [Symbol names](chat-icon.types.ts) pair each action and status with its drawing.
- [Template](chat-icon.component.html) keeps the path for each symbol next to the
  [styles](chat-icon.component.css) used by its host.

## How it connects

The [workspace](../../../features/conversations/workspace/README.md) and
[approval messages](../../../features/tools/approvals/README.md) provide the icon name.

## How to run or test it

Open the built workspace in Chromium to check the symbols and their labels.

```sh
nice -n 10 npm run visual:f5-workspace
```
