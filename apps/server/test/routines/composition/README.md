# Preparing a Routine delivery

Check how the Server brings together a worker, a company account and a Computer to run
one scheduled request.

## What it is responsible for

Give a due Routine a private thread and a spending allowance. Change access, ownership,
the selected tool or a credential while delivery is under way. Check that the worker
rechecks permission before it releases the message.

## Main files

- [Preparation fixture](composition-fixture.ts) creates the account, grants, budget writer
  and private Computer. It also closes the temporary services after each case.
- [Delivery checks](../../routine-composition.test.ts) interrupt preparation and retry
  work using the events that were actually saved.

## How it connects

The [delivery code](../../../src/routines/delivery/README.md) uses NATS to save each step.
OpenFGA verifies access. A local Computer records the frames it receives so a test can tell
the difference between preparing a thread and starting a turn.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routine-composition.test.ts
```
