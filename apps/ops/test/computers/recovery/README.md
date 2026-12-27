# Computer recovery tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Background workers](../../../README.md) › [Background worker tests](../../README.md) › [Computer lifecycle tests](../README.md) › Computer recovery tests

**Checking assistant computers**

A computer loss is recorded → **Tests replay or interrupt it** → The latest claim is checked

News of an old computer loss can arrive after a replacement has already been claimed. These
tests check that the newer claim survives and that an interrupted reader resumes at its
saved position. A failure could mean a healthy replacement is disturbed or missing events go
unreported.

## What it is responsible for

Protect the latest claim when an earlier event arrives again. Check the
watcher resumes a read at the saved position and reports missing events.

## Main files

- [Claims after a loss](backfill-lifecycle.test.ts) covers a newer claim,
  a removed owner and repeated losses.
- [Watcher reads](watcher-read-recovery.test.ts) checks interrupted
  reads and gaps in the event stream.

## How it connects

The computer lifecycle worker relies on this saved history before it requests a replacement.

The [lifecycle worker](../../../../../libs/computers/lifecycle/README.md)
checks the saved history before requesting a replacement. The watcher
tests use the [Computer fixture](../computer-fixture.ts) to interrupt a read.

## How to run or test it

With the [Ops test services](../../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/computers/recovery/`.
