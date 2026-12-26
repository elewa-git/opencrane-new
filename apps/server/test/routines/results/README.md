# Routine results and receipts

Check when the service can record a terminal result and release the current slot.

## What it is responsible for

An interrupted command may have saved a result even though the caller received no reply.
Retry it against the saved history. Keep the slot occupied if a required receipt is missing
or the amount settled against the run changes during the check.

## Main files

[Successful completion](routine-success.test.ts) checks company tool responses, credentials
and settlement before and after an interrupted write.

## How it connects

The [recovery code](../../../src/routines/recovery/README.md) checks evidence against the
budget writer and the NATS event store. The [Routine examples](../examples.ts) identify the
expected records independently of the command implementation.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/results
```
