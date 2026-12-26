# Computer recovery tests

Check how Ops handles an old Computer loss and an interrupted read of the
saved events for a Computer.

## What it is responsible for

Protect the latest claim when an earlier event arrives again. Check the
watcher resumes a read at the saved position and reports missing events.

## Main files

- [Claims after a loss](backfill-lifecycle.test.ts) covers a newer claim,
  a removed owner and repeated losses.
- [Watcher reads](watcher-read-recovery.test.ts) checks interrupted
  reads and gaps in the event stream.

## How it connects

The [lifecycle worker](../../../../../libs/computers/lifecycle/README.md)
checks the saved history before requesting a replacement. The watcher
tests use the [Computer fixture](../computer-fixture.ts) to interrupt a read.

## How to run or test it

With the [Ops test services](../../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/computers/recovery/`.
