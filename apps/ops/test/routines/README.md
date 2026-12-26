# Routine worker checks

Keep the existing scheduling behaviour covered while new scheduling stays off.

## What it is responsible for

Check when a run is due and who is allowed to record it after a worker stops.

## Main files

- [Occurrences](occurrences/README.md) cover claims, missed times and skips.
- [Dispatch](dispatch/README.md) covers leadership, scans and worker recovery.

## How it connects

The checks use the [shared clocks and locks](../support/README.md) and
exercise the [Ops worker](../../src/README.md) with disposable services.

## How to run or test it

Use the [Ops test setup](../../README.robot.md) and run
`nice -n 10 npx vitest run apps/ops/test/routines --maxWorkers=1`.
