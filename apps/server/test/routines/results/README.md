# Routine results and receipts

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Routine requests](../README.md) › Routine results and receipts

**Running scheduled work**

Finish the turn → **Check receipts and close the run** → Read results or start the next run

A scheduled run needs a clear ending before the next one takes its place. These tests check
that ending when a reply is lost, a receipt is missing or the settled amount changes during
the check. A failure could start the next run too early, close a run twice or show results
to someone who has lost access.

## What it is responsible for

An interrupted command may have saved a result even though the caller received no reply.
Retry it against the saved history. Keep the slot occupied if a required receipt is missing
or the amount settled against the run changes during the check. Verify that changes to
membership or ownership take effect before the service returns a page of results.

## Main files

- [Successful completion](routine-success.test.ts) checks company tool responses,
  credentials and settlement before and after an interrupted write.
- [Interrupted runs](routine-finish.test.ts) check the Computer and budget records
  needed to close a run exactly once.
- [Run history](routine-runs.test.ts) checks access and page order after the service
  rebuilds the list in PostgreSQL. An invalid page token must reveal no results.

## How it connects

The recovery code compares budget records with saved events, and the tests use separate
examples to confirm which result and history page should be returned.

The [recovery code](../../../src/routines/recovery/README.md) checks evidence against the
budget writer and the NATS event store. The [Routine examples](../examples.ts) identify the
expected records independently of the command implementation.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/results
```
