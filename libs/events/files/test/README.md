# File contract examples

Keep new and older delivery receipts readable together.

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

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/files/test`.
