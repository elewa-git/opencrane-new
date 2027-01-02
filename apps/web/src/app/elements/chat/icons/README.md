# Chat icons

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Shared controls](../../README.md) › [Shared chat controls](../README.md) › Chat icons

**Working in a chat session**

Open a conversation → **Recognise an action by its symbol** → Use the control

Chat has many small controls, and a consistent symbol helps people recognise an action
wherever it appears. This folder draws the icons for session controls, activity reports and
approval messages.

## What it is responsible for

Keep the same symbol for an action across the transcript, menus and panel. Keep each
symbol hidden from screen readers so the control supplies the accessible name.

## Main files

- [Icon component](chat-icon.component.ts) draws the symbol requested by the enclosing control.
- [Symbol names](chat-icon.types.ts) pair each action and status with its drawing.
- [Template](chat-icon.component.html) keeps the path for each symbol next to the
  [styles](chat-icon.component.css) used by its host.

## How it connects

The workspace and approval messages name the icon they need, and this component draws it.

The [workspace](../../../features/conversations/workspace/README.md) and
[approval messages](../../../features/tools/approvals/README.md) provide the icon name.

### Business logic

- An action keeps the same symbol across the transcript, menus and panel.
- Icons are hidden from screen readers, so the surrounding control must supply the
  accessible name.

## How to run or test it

Open the built workspace in Chromium to check the symbols and their labels.

```sh
nice -n 10 npm run visual:f5-workspace
```
