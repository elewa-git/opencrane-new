# Routine workers

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Workers and operator commands](../README.md) › Routine workers

**Running scheduled routines**

A routine's schedule is saved → **A worker checks the due time** → The outcome is recorded

A routine is work planned for a particular time. These checks decide which worker may look
for due routines and what should be recorded for each time. The normal worker currently
starts with scheduling disabled.

## What it is responsible for

Separate the choice of worker from the decision to claim, miss or skip a scheduled time.

## Main files

- [Dispatch](dispatch/README.md) checks worker leadership and selects candidates.
- [Occurrences](occurrences/README.md) check one time against the recorded schedule.

## How it connects

The Ops worker supplies the current settings, and the operator guide explains the worker
lock and the recorded outcomes.

The [Ops worker](../worker.ts) supplies the current settings. A replay
cannot start scheduled work. The [operator guide](../../README.robot.md)
describes the worker lock and the recorded outcomes.

### Business logic

```mermaid
flowchart TD
  decision{"Is scheduling enabled?"} -->|Yes| yesPath["Check for due routines"]
  decision -->|No| noPath["Leave routines undispatched"]
```

- Choosing the worker is kept separate from deciding whether a time is claimed, missed or
  skipped.

## How to run or test it

Use the [routine checks](../../test/routines/README.md) with their disposable services.
