# Private file previews

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation file requests](../README.md) › Private file previews

**Reading a file in a conversation**

Select an attachment → **Load a private preview** → Close or download it

A member may want to read an attached PDF without leaving the chat. This part of the website
loads the file and picks a suitable viewer. It releases the local copy when the dialog
closes, reloads or moves to another file.

## What it is responsible for

Read at most 20 MiB. Choose the viewer from the checked reply, keep HTML
out of the viewer and tell the workspace when to recheck access.

## Main files

The [preview store](file-preview.store.ts) reads the file and supplies
[viewer choices](file-preview.types.ts). The [thumbnail store](thumbnail.store.ts)
handles retries for one card without changing the open preview.

## How it connects

The preview dialog uses the result to show the file or a recovery action, while small images
on message cards handle their own retries.

The [dialog](../../../src/app/features/files/preview/README.md) uses the store.
A [file address](../file-url.ts) identifies the requested file. Server checks
whether the member may still open it.

### Business logic

```mermaid
flowchart TD
  decision{"May the member still open it?"} -->|Yes| yesPath["Show a suitable viewer"]
  decision -->|No| noPath["Recheck workspace access"]
```

- Reading stops at 20 MiB.
- HTML stays out of the viewer.
- Server decides whether the member may still open the file, and the workspace is told when
  to check access again.

## How to run or test it

Run the [Files checks](../README.md#how-to-run-or-test-it). The
[preview tests](file-preview.store.spec.ts) cover size limits and cancellation.
The [card tests](../../../src/app/features/files/card/conversation-file-card.component.spec.ts)
cover focus during a thumbnail retry.
