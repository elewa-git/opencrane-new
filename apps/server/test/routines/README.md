# Routine requests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › Routine requests

**Running scheduled work**

Save a Routine → **Check its requests and permissions** → Record the delivery receipt

A Routine is a saved request for an assistant to do scheduled work, such as a regular
report. These tests check who may run it, what it may spend and where the result goes. A
failure could mean that work ran without permission or its receipt was wrong. Automatic
scheduling stays disabled.

## What it is responsible for

Exercise existing requests, access decisions and delivery receipts within the test
installation. Leave automatic scheduling disabled.

## Main files

- [Examples](examples.ts) keep expected records independent of production constants and
  read the initial fields from the saved event catalogue. They also check that
  an invalid token gets only a restart reply for both lists and run history.
- [Routine visibility and status](availability/README.md)
- [Company access before a run](company/README.md)
- [Private sessions and spending limits](session/README.md)
- [Preparing a delivery](composition/README.md)
- [Sending and stopping a Routine](sender/README.md)
- [Routine delivery and consent](delivery/README.md)
- [Changes to access and approvals](controls/README.md)
- [Handing a run to a Computer](handoff/README.md)
- [Run results and receipts](results/README.md)
- [Computer frames](bridge-frames.ts) record which requests reach a private thread.
- [Start failures](bridge-refusal.test.ts) check what the Computer may learn after a refusal.

## How it connects

Developers changing Routines run these checks against a test installation with a recorded
run and a Computer that can receive it.

[Routine fixtures](../support/routines/README.md) provide a recorded run and the Computer
that can receive it.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines
```
