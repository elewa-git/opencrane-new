# Routine dispatch

Keep one worker responsible for scanning the installation’s saved schedules.

## What it is responsible for

Check whether scheduling is enabled and whether the worker can deliver a claim.
A replay cannot dispatch work.

## Main files

- [Startup](routine-production.ts) returns without dispatch when scheduling is disabled.
- [Leadership](routine-leadership.ts) uses the database session that owns the lock.
- [Scan](routine-scan.ts) checks candidates and passes eligible work to the supplied callback.

## How it connects

The [Ops worker](../../worker.ts) provides the settings.
[Occurrence checks](../occurrences/README.md) decide what can be recorded for a time.

## How to run or test it

Use the [worker tests](../../../test/routines/dispatch/README.md) for
competing sessions, replay and recovery after a lost connection.
