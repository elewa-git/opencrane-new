# Routine results and receipts

Check when a run ends, when the next one can start and who can read the results.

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

The [recovery code](../../../src/routines/recovery/README.md) checks evidence against the
budget writer and the NATS event store. The [Routine examples](../examples.ts) identify the
expected records independently of the command implementation.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/results
```
