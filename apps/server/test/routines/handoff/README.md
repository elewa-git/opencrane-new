# Handing a Routine to a Computer

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Routine requests](../README.md) › Handing a Routine to a Computer

**Running scheduled work**

Prepare the run → **Wake the Computer and hand over** → Start the approved turn

Once a scheduled run is prepared, a worker passes it to the Computer that will carry it out.
That Computer may be asleep, or the worker may restart halfway through. A failure could mean
that work arrived twice, reached a replaced Computer or continued after a cancellation or
after the worker lost its right to spend.

## What it is responsible for

Start the recorded Computer when needed. Refuse delivery if the worker loses the right
to spend, the Computer changes or the request is cancelled.

## Main files

- [Handoff](routine-handoff.test.ts) checks delivery, retries, spending limits and
  recovery after a restart.
- [Wake](wake.test.ts) covers cancellation, deadlines and replacement of a Computer.
- [The fixture](handoff-fixture.ts) prepares the worker, access grants, saved events and
  private connection to a Computer.

## How it connects

Developers compare the requests recorded by the test Computer with the approved thread to
spot any unexpected turn.

The [Routine fixtures](../../support/routines/README.md) provide the Computer and its
recorded run. [Computer frames](../bridge-frames.ts) show which requests reached the
thread so the tests can detect an unexpected turn.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/handoff
```
