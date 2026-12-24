# Memory worker tests

Check that Ops can repeat a nightly scan or resume a cleanup job without
bringing back forgotten information.

## What it is responsible for

Verify recovery after interrupted key deletion and job retries. Check that
the worker reports a malformed database address without printing credentials.

## Main files

- [Cleanup](memory-cleanup.test.ts) checks the records and keys left
  after a correction or a request to forget information.
- [Correction checks](memory-correction.test.ts) verify which revisions can
  still be read and which keys must be destroyed after a correction.
- [Restart checks](worker-memory-cleanup.test.ts) run the dispatcher again
  with pending, failed and completed work.
- [Startup checks](worker-memory-startup.test.ts) run the Memory worker
  with an invalid address and inspect its output.
- [Nightly process](nightly-process.ts) pauses one scan after reading
  the latest event position so that two scans can start together.

## How it connects

[The nightly tests](../nightly-memory.test.ts) start two copies of the
[Ops scan](../../src/nightly-memory.ts). The [Memory handlers](../../../../libs/memory/changes/README.md)
record the outcome of cleanup in NATS. The dispatcher uses PostgreSQL
to track unfinished jobs.

## How to run or test it

With the [Ops test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/memory/ apps/ops/test/nightly-memory.test.ts`.
