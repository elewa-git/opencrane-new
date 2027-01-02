# Preparing a Routine delivery

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Routine requests](../README.md) › Preparing a Routine delivery

**Running scheduled work**

A Routine becomes due → **Prepare its thread and allowance** → Release the message

When a Routine is due, it needs a private thread, a spending allowance and permission to use
its chosen tool. These tests change access, ownership or a credential while that preparation
is under way. A failure could mean that a message was released after permission was lost, or
that an interrupted delivery could not resume from its saved events.

## What it is responsible for

Give a due Routine a private thread and a spending allowance. Change access, ownership,
the selected tool or a credential while delivery is under way. Check that the worker
rechecks permission before it releases the message.

## Main files

- [Preparation fixture](composition-fixture.ts) creates the account, grants, budget writer
  and private Computer. It also closes the temporary services after each case.
- [Delivery checks](routine-composition.test.ts) interrupt preparation and retry
  work using the events that were actually saved.

## How it connects

The delivery code is run against a local Computer that records what it receives, so
developers can tell a prepared thread from a turn that has started.

The [delivery code](../../../src/routines/delivery/README.md) uses NATS to save each step.
OpenFGA verifies access. A local Computer records the frames it receives so a test can tell
the difference between preparing a thread and starting a turn.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/composition
```
