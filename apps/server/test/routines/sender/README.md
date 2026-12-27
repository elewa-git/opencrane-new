# Sending and stopping a Routine

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Routine requests](../README.md) › Sending and stopping a Routine

**Running scheduled work**

Hand over the run → **Send or stop the turn** → Save the result and final charge

A worker needs current permission to start a turn on a Computer, and a reliable way to stop
it later. These tests change permissions and spending limits, request stops and restart the
service. A failure could mean that work continued after access was lost, the original result
disappeared or the run was charged twice.

## What it is responsible for

Require current permission when a worker sends a turn. Check how a running turn responds
to a stop, a new spending limit or lost access. A restart must keep the original result
and must never charge for it twice.

## Main files

- [Sending a turn](routine-sender.test.ts) covers retries, changed permissions
  and the final check before the Computer executes the request.
- [Stopping and recovering](routine-stop-recovery.test.ts) checks acknowledgements,
  private output, saved receipts and the final charge.

## How it connects

Developers use an approved example run to check that recovery replays the saved events
before deciding whether the run can finish.

The [Routine fixture](../../support/routines/README.md) supplies a Computer, budget
writer and approved occurrence for each test. The [recovery code](../../../src/routines/recovery/README.md)
replays the saved events in NATS before deciding whether it can finish the run.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/sender
```
