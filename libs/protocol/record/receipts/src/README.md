# Saved positions

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Record messages](../../README.md) › [Receipts for saved changes](../README.md) › Saved positions

**Saving a message or file**

Check the file size → **Check the saved position** → Use the file or follow progress

The website needs evidence that a message or upload was saved before it relies on the
result. These checks cover the saved position and, for attachments, the file details. A
separate size check runs before a conversation is created for an attachment.

## What it is responsible for

Require a position for every save. Check the file fields when an attachment is involved.

## Main files

Web calls `exceedsUploadLimit` before creating a conversation for an attachment.
The [receipt module](append-receipt.ts) defines both checks for the
[receipt package](../README.md). The [progress module](progress.ts) checks
the directory and permissions independently, without loading file checks.

## How it connects

The upload store uses these checks to read a reply, while a separate check follows updates
to the directory and permissions.

The [upload store](../../../../../apps/web/state/files/uploads/upload.ts)
checks the reply using the same file id as the [event](../../../../events/files/src/file-events.ts).
The checks never write an event.

### Business logic

```mermaid
flowchart TD
  decision{"Does the save include an attachment?"} -->|Yes| yesPath["Check position and file fields"]
  decision -->|No| noPath["Check the position"]
```

- Every save needs a position, and an attachment also needs valid file fields.
- These checks read evidence and never write an event.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-record-receipts` at the root.
