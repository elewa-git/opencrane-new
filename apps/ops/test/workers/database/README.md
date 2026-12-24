# PostgreSQL connection tests

Check that the installed services fit within the PostgreSQL connection
limit and that a busy dispatcher can still read its queue.

## What it is responsible for

Count the configured connections across services. Hold a transaction
open in each worker slot and check that queue queries still finish.

## Main files

- [Connection count](connection-budget.test.ts) measures the pools the
  services open and checks the total against the packaged database limit.
- [Pool shutdown](pool-shutdown.test.ts) checks concurrent shutdown and both error causes.
- [Queue capacity](worker-pool.test.ts) starts the dispatcher and checks
  that occupied reaction slots cannot exhaust the queue pool.

## How it connects

The [worker fixture](../README.md) runs the real dispatcher. Its
[database configuration](../../../src/dispatcher/dispatcher-database.ts) reserves
connections for queue operations separately from reaction work.

## How to run or test it

With `PG_TEST_URL` pointing to a disposable PostgreSQL service, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/workers/database/`.
