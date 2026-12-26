# Assistant file publication

Follow a file from the assistant’s completed turn to the link a member can use in chat.

## What it is responsible for

Check that retrying a report keeps the same file and byte allowance. Refused files must
have no download link. Only conversation members may download accepted files.

## Main files

- [assistant-artifacts.test.ts](assistant-artifacts.test.ts) interrupts file publication
  and checks the saved reports after the event store reopens.
- [assistant-files.test.ts](assistant-files.test.ts) checks the bytes served to a member,
  rejects another member’s request and closes a chat during a scan.

## How it connects

The [Server file handlers](../../../src/files/README.md) save uploads and file cards in
the NATS event log. The [upload fixtures](../../support/uploads/README.md) start MinIO
for storage and ClamAV for scanning. The tests supply file bytes in place of a desktop.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/files/publication
```
