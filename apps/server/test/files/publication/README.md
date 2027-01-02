# Assistant file publication

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [File requests](../README.md) › Assistant file publication

**Sharing a file**

Assistant finishes its turn → **Scan and publish the file** → Member downloads from chat

An assistant can finish its work by giving the conversation a file to download. These tests
check that a repeated report keeps the same file and size allowance, and that only
conversation members can download it. A failure could mean duplicate files, a link to a
refused file or access for someone outside the chat.

## What it is responsible for

Check that retrying a report keeps the same file and byte allowance. Refused files must
have no download link. Only conversation members may download accepted files.

## Main files

- [assistant-artifacts.test.ts](assistant-artifacts.test.ts) interrupts file publication
  and checks the saved reports after the event store reopens.
- [assistant-files.test.ts](assistant-files.test.ts) checks the bytes served to a member,
  rejects another member’s request and closes a chat during a scan.

## How it connects

The tests supply file bytes in place of a desktop, then check the saved reports and
downloads from Server's file handlers.

The [Server file handlers](../../../src/files/README.md) save uploads and file cards in
the NATS event log. The [upload fixtures](../../support/uploads/README.md) start MinIO
for storage and ClamAV for scanning. The tests supply file bytes in place of a desktop.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/files/publication
```
