# Failed job tests

These tests exercise the reports and cancellation against PostgreSQL.

## What it is responsible for

Check which jobs appear, their order and the fields each caller receives.
Check that a cancellation can only apply once to an original failed job.

## Main files

[Queue tests](jobs.test.ts) create the columns used by these operations
and insert failures out of order alongside a diagnostic copy and an active job.

## How it connects

The [queue operations](../src/README.md) use a disposable database from
[Projections](../../../projections/main/test/database.ts).
The [upgrade tests](../../main/test/upgrade.test.ts) run the real Ops commands
against a queue created by pg-boss.

## How to run or test it

Set up [the test database](../README.md#how-to-run-or-test-it) and run
`nice -n 10 npx vitest run --maxWorkers=1 libs/handlers/jobs/test`.
