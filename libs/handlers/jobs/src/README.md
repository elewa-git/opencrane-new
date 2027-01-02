# Failed job operations

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Handlers](../../README.md) › [Failed jobs](../README.md) › Failed job operations

**Handling a failed background job**

List the failed jobs → **Operator picks one** → Cancel if still failed

When a background job stops retrying, someone has to find it and decide whether it should be
cancelled. This code reads the failed jobs from the queue and carries out a cancellation if
the operator asks for one.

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

### Business logic

```mermaid
flowchart TD
  decision{"Requested job still failed?"} -->|Yes| yesPath["Cancel it"]
  decision -->|No| noPath["Leave it unchanged"]
```

- A subscription upgrade can read the list of failed jobs, but only an operator can ask to
  cancel one.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it) to exercise
the command with a disposable database.
