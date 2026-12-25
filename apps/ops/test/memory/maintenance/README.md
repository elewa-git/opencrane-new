# Nightly Memory checks

Check which saved revisions the nightly scan sends for review, even if
two workers start together or a previous run is still pending.

## What it is responsible for

Keep the selection tied to the intended start time. Check a duplicate
schedule cannot create a second review and that a missed night leaves
the member’s saved facts intact.

## Main files

- [Preparation](memory-prepare.test.ts) checks the private request for a due night.
- [Saved inputs](inputs.ts) give the scanner and dispatcher the same scope,
  revision key and expected actions.
- [Nightly scans](nightly-memory.test.ts) check repeated delivery,
  delayed runs and recovery after the worker stops.
- [Scan process](nightly-process.ts) pauses at the saved event position
  until the parent test is ready to release both workers.

## How it connects

The [Ops scan](../../../src/nightly-memory.ts) reads saved events and
compares the projected facts in PostgreSQL. [Handlers](../../../../../libs/handlers/main/README.md)
schedule work and deliver the saved result.

## How to run or test it

With the [Ops test services](../../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/memory/maintenance/`.
