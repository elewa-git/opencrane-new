# Nightly Memory checks

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Background workers](../../../README.md) › [Background worker tests](../../README.md) › [Memory worker tests](../README.md) › Nightly Memory checks

**Checking the nightly Memory review**

A review night falls due → **Tests start two scans** → The chosen revisions are compared

The nightly Memory scan picks saved facts for review. These tests start two workers
together, delay a run and stop a worker partway through. A failure could mean a second
review is created, the wrong revisions are chosen or a missed night alters a member's saved
facts.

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

The scan compares saved events with the facts in PostgreSQL, and the handlers schedule the
work and deliver the saved result.

The [Ops scan](../../../src/nightly-memory.ts) reads saved events and
compares the projected facts in PostgreSQL. [Handlers](../../../../../libs/handlers/main/README.md)
schedule work and deliver the saved result.

## How to run or test it

With the [Ops test services](../../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/memory/maintenance/`.
