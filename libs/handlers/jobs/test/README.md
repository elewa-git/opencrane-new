# Failed job tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Handlers](../../README.md) › [Failed jobs](../README.md) › Failed job tests

**Handling a failed background job**

Create sample failures → **Check the report** → Try the cancellation

An operator relies on the failure report before cancelling anything. These tests fill a
PostgreSQL queue with failures out of order, a diagnostic copy and an active job, then check
what is listed and what can be cancelled. A failure here could mean that an operator sees
the wrong jobs, or that a cancellation affects work it should leave alone.

## What it is responsible for

Check which jobs appear, their order and the fields each caller receives.
Check that a cancellation can only apply once to an original failed job.

## Main files

[Queue tests](jobs.test.ts) create the columns used by these operations
and insert failures out of order alongside a diagnostic copy and an active job.

## How it connects

The [queue operations](../src/README.md) use a disposable database from
[Projections](../../../projections/database/test/database.ts).
The [upgrade tests](../../../../tests/integration/handlers/dispatch/test/upgrade.test.ts) run the real Ops commands
against a queue created by pg-boss.

### Business logic

- The same failed job can be cancelled only once.

## How to run or test it

Set up [the test database](../README.md#how-to-run-or-test-it) and run
`nice -n 10 npx vitest run --maxWorkers=1 libs/handlers/jobs/test`.
