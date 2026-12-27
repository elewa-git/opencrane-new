# Computers

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Website features](../README.md) › Computers

**Watching an assistant work**

Open the conversation → **Watch the computer** → Save a screenshot

When an assistant is working on its computer, a person may want to see what is on the
screen. This feature shows the whole desktop from a chat they can read. The assistant uses
one computer across its chats, so other work may be visible. The view is for watching only.

## What it is responsible for

Show when the desktop is available, when access is being checked and when
the picture must be hidden. Keep the display read-only.

## Main files

[Capture status](capture-status.component.ts) keeps keyboard focus on a
screenshot request while the member checks the result or tries again.

[Live view](live-view/README.md) opens the desktop in a dialog, scales the
picture and lets the person ask chat to save a screenshot.

## How it connects

Chat supplies the conversation and opens the view, and members can ask chat to save a
screenshot of what they see.

[Chat](../conversations/workspace/README.md) supplies the conversation.
[Computer state](../../../../state/computers/README.md) follows the permission
notices that Server sends alongside the desktop images.

### Business logic

```mermaid
flowchart TD
  decision{"Is viewing access confirmed?"} -->|Yes| yesPath["Show the desktop"]
  decision -->|No| noPath["Hide the picture"]
```

- The display explains when the desktop is available and when access is being checked.
- The picture is hidden when the member's permission to view it is no longer confirmed.
- Keyboard focus stays on the screenshot request while the member checks the result or tries
  again.

## How to run or test it

Run the [Live view checks](live-view/README.md#how-to-run-or-test-it) from
the repository root.
