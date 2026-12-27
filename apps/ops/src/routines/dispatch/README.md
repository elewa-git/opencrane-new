# Routine dispatch

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Background workers](../../../README.md) › [Workers and operator commands](../../README.md) › [Routine workers](../README.md) › Routine dispatch

**Running scheduled routines**

Worker starts with its settings → **One leader scans saved schedules** → Eligible times go for checking

Two workers scanning the same schedules could both try to start one routine. The scan
therefore belongs to a single worker, which passes on only eligible work. Scheduling is
disabled when the normal worker starts, so no routines are sent out by default.

## What it is responsible for

Check whether scheduling is enabled and whether the worker can deliver a claim.
A replay cannot dispatch work.

## Main files

- [Startup](routine-production.ts) returns without dispatch when scheduling is disabled.
- [Leadership](routine-leadership.ts) uses the database session that owns the lock.
- [Scan](routine-scan.ts) checks candidates and passes eligible work to the supplied callback.

## How it connects

The Ops worker provides the settings, and the occurrence checks then decide what can be
recorded for each time.

The [Ops worker](../../worker.ts) provides the settings.
[Occurrence checks](../occurrences/README.md) decide what can be recorded for a time.

### Business logic

```mermaid
flowchart TD
  decision{"Does this session own the lock?"} -->|Yes| yesPath["Scan for eligible routines"]
  decision -->|No| noPath["Do not scan"]
```

- Startup returns without dispatching anything when scheduling is disabled.
- The worker must be able to deliver a claim before it dispatches work.
- Leadership belongs to the database session that owns the lock.

## How to run or test it

Use the [worker tests](../../../test/routines/dispatch/README.md) for
competing sessions, replay and recovery after a lost connection.
