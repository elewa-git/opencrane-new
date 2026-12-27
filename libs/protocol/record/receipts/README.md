# Receipts for saved changes

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Record messages](../README.md) › Receipts for saved changes

**Saving a message or file**

Send a message or upload → **Check the save receipt** → Attach the file or await updates

## What this is

After sending a message or uploading a screenshot, a member needs to know that it was saved.
A receipt gives the saved position of the change. For an upload, it also gives the file ID
the browser needs to attach the screenshot to a conversation.

## Where it fits

The website and the packages that define command replies share these checks, while Groups
and Ownership use separate progress checks.

[Record](../README.md) defines the evidence a member can see after a save.
[Web](../../../../apps/web/state/files/README.md) and the packages that define
[command replies](../../chat/changes/README.md) use the same checks. They run in memory
and need no database or network connection.
[Groups](../../people/groups/README.md) and [Ownership](../../people/ownership/README.md)
use the separate progress checks to
tell a saved change from one already visible in the directory and permissions.

```mermaid
flowchart LR
  web["Web<br/>chat and uploads"] -.-> receipts["Record receipts<br/>saved change"]
  groups["People<br/>group and ownership changes"] -.-> receipts
  commands["Protocol<br/>command replies"] -.-> receipts
  receipts -.-> events["Events<br/>file size, id and scan warning"]
  receipts -.-> zod["Zod<br/>reply checks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Are the position and any file details valid?"} -->|Yes| yesPath["Accept the save status"]
  decision -->|No| noPath["Leave the save unconfirmed"]
```

- A file that is too large is caught before the upload starts.
- An upload receipt needs a file ID and may warn about the age of the virus list.
- If a reply is lost, a retry can return the original file ID and position.
- A saved change may still be waiting to appear in the reader's view.

## What it is responsible for

- Check whether a file is too large before Web starts uploading it.
- Check the save status and the event's position in its stream.
- Check a file id and any warning about the age of the virus list.
- Leave access checks and the write itself to the command handler.

## Processes it handles

A member uploads a file and loses the reply. A retry can return the original
file id and position. The same check works for either reply. A saved change
may still be waiting for the reader's view to catch up.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/record/receipts/test` at the root.
For example, a position of zero cannot confirm a save.

```ts
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';

const reply = { status: 'appended', sequence: 0 };
const result = appendReceiptSchema.safeParse(reply);
// result.success is false.
```

## Where to read more

- [Reply fields](README.robot.md) describe the checks for each save.
- [Source](src/README.md) and [examples](test/README.md) show valid and refused replies.
