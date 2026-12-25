# Routine workers

Keep the existing scheduling checks together inside Ops. The normal worker
starts with scheduling disabled.

## What it is responsible for

Separate the choice of worker from the decision to claim, miss or skip a scheduled time.

## Main files

- [Dispatch](dispatch/README.md) checks worker leadership and selects candidates.
- [Occurrences](occurrences/README.md) check one time against the recorded schedule.

## How it connects

The [Ops worker](../worker.ts) supplies the current settings. A replay
cannot start scheduled work. The [operator guide](../../README.robot.md)
describes the worker lock and the recorded outcomes.

## How to run or test it

Use the [routine checks](../../test/routines/README.md) with their disposable services.
