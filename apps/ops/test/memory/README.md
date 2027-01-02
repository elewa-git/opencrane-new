# Memory worker tests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Background worker tests](../README.md) › Memory worker tests

**Checking that Memory forgets**

A member corrects or forgets something → **Tests interrupt and repeat cleanup** → Remaining records are checked

When a member corrects or forgets a saved fact, the old version should not return to Memory
because cleanup stopped halfway. These tests restart and repeat that work, then check the
remaining records and keys. They cover saved facts and do not show that chat messages are
erased.

## What it is responsible for

Verify recovery after interrupted key deletion and job retries. Check that
the worker reports a malformed database address without printing credentials.

## Main files

- [Saved records](records.ts) give the correction and nightly checks
  independent examples of event names and actors.
- [Cleanup](memory-cleanup.test.ts) checks the records and keys left
  after a correction or a request to forget information.
- [Correction checks](memory-correction.test.ts) verify which revisions can
  still be read and which keys must be destroyed after a correction.
- [Restart checks](worker-memory-cleanup.test.ts) run the dispatcher again
  with pending, failed and completed work.
- [Startup checks](worker-memory-startup.test.ts) run the Memory worker
  with an invalid address and inspect its output.
- [Nightly checks](maintenance/README.md) verify the records picked
  for review and the recovery of a missed scan.

## How it connects

The tests also start two copies of the nightly scan and check that a malformed database
address is reported without printing credentials.

[The nightly tests](maintenance/nightly-memory.test.ts) start two copies of the
[Ops scan](../../src/nightly-memory.ts). The [Memory handlers](../../../../libs/memory/changes/README.md)
record the outcome of cleanup in NATS. The dispatcher uses PostgreSQL
to track unfinished jobs.

## How to run or test it

With the [Ops test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/memory/`.
