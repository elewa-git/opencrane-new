# Routine worker checks

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Background worker tests](../README.md) › Routine worker checks

**Checking scheduled routines**

A routine comes due → **Tests stop or replace the worker** → The recorded outcome is checked

A scheduled routine should keep one clear outcome even when its worker stops. These tests
check when a run is due and who may record it. A failure could mean a routine is claimed
twice, wrongly missed or recorded by a worker that has lost its place.

## What it is responsible for

Check when a run is due and who is allowed to record it after a worker stops.

## Main files

- [Occurrences](occurrences/README.md) cover claims, missed times and skips.
- [Dispatch](dispatch/README.md) covers leadership, scans and worker recovery.

## How it connects

The checks protect the existing scheduling behaviour while new scheduling stays off, using
shared clocks and locks with disposable services.

The checks use the [shared clocks and locks](../support/README.md) and
exercise the [Ops worker](../../src/README.md) with disposable services.

## How to run or test it

Use the [Ops test setup](../../README.robot.md) and run
`nice -n 10 npx vitest run apps/ops/test/routines --maxWorkers=1`.
