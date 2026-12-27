# File contract examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [File events and delivery messages](../README.md) › File contract examples

**Sharing a file with an assistant**

Upload or refuse a file → **Test the resulting record** → Read old and new receipts

Older delivery receipts must stay readable as the file format grows. These tests send
independent examples through the file checks without needing a file store. They also try the
exact limits on bytes, file names and screenshots.

## What it is responsible for

Check that scan warnings stay on uploaded files, that refusals cannot retain
storage keys and that only a refusal can follow sixteen files.
Check each refusal reason and the precise limits on bytes, file names and screenshots.

## Main files

[File tests](file-events.test.ts) supply independent wire examples to the
[file schemas](../src/file-events.ts).

## How it connects

These examples need no object store. [Server delivery tests](../../../../apps/server/test/files/delivery/file-delivery.test.ts)
exercise the WebSocket exchange separately.

### Business logic

- A failure could mean that a scan warning is lost from an uploaded file, or that a refused
  file keeps a storage key.
- It could also mean that another file is accepted after sixteen, when only a refusal may
  follow.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/files/test`.
