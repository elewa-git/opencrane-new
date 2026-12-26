# Handing a Routine to a Computer

Check that a scheduled run reaches the approved thread once, even after a worker restarts.

## What it is responsible for

Start the recorded Computer when needed. Refuse delivery if the worker loses the right
to spend, the Computer changes or the request is cancelled.

## Main files

- [Handoff](../../routine-handoff.test.ts) checks delivery, retries, spending limits and
  recovery after a restart.
- [Wake](wake.test.ts) covers cancellation, deadlines and replacement of a Computer.
- [The fixture](handoff-fixture.ts) prepares the worker, access grants, saved events and
  private connection to a Computer.

## How it connects

The [Routine fixtures](../../support/routines/README.md) provide the Computer and its
recorded run. [Computer frames](../bridge-frames.ts) show which requests reached the
thread so the tests can detect an unexpected turn.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routine-handoff.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/handoff
```
