# Routine delivery fixtures

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Routine sender fixtures](../README.md) › Routine delivery fixtures

**Running a scheduled routine**

Set the test clock for an existing routine → **Observe the run being sent** → Check its saved input and budget

Testing a routine should be possible without scheduling real work. These helpers control the
clock and watch each run as it is sent, then check the instructions and budget it used. A
failure could mean that a run started when its recorded decision no longer allowed it, or
used the wrong input or spending limit.

## What it is responsible for

Observe dispatch, control the clock and verify the saved input and budget used by each run.

## Main files

- [routine-dispatch-observation.ts](routine-dispatch-observation.ts)
- [routine-input-authority.ts](routine-input-authority.ts)
- [routine-prose.ts](routine-prose.ts)
- [routine-sender-clock.ts](routine-sender-clock.ts)
- [routine-spending.ts](routine-spending.ts)

## How it connects

Routine tests use these observations to check when a recorded decision still permits work.

[Routine tests](../../../routines/delivery/README.md) check when the recorded decision still
permits work.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/sender/routine-sender.test.ts
```
