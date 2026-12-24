# Failed job operations

The Ops command lets an operator inspect work that has stopped retrying.

## What it is responsible for

Report the original failures and cancel only a failed original that still
matches the operator's request.

## Main files

- [Queue operations](jobs.ts) list failed originals for operators and upgrades.
  Only the operator can request cancellation.
- [Job reports](jobs.types.ts) describe the fields returned to callers.

## How it connects

The [Ops command](../../../../apps/ops/src/dispatcher/jobs.ts) checks arguments and
opens the connection. [Projections](../../../projections/main/src/db.ts) provides
the query and transaction interfaces used to access the queue.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it) to exercise
the command with a disposable database.
