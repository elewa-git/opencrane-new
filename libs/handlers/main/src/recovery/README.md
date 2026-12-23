# Interrupted event reads

Workers need to distinguish a temporary read failure from a gap in the event log.

## What it is responsible for

Recognise interrupted event reads. The caller decides which operation to retry and when to stop.

## Main files

- [event-input.ts](event-input.ts) recognises event store outages and read timeouts.

## How it connects

The [table workers and computer watcher](../../../../../apps/ops/src/README.md)
use the same check with [the retry policy](../jetstream-recovery.ts).

## How to run or test it

Run the error checks from the repository root.

```sh
nice -n 10 npx vitest run libs/handlers/main/test/event-input.test.ts
```
