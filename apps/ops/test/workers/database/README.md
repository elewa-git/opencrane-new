# PostgreSQL connection tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Background workers](../../../README.md) › [Background worker tests](../../README.md) › [Worker startup and recovery fixtures](../README.md) › PostgreSQL connection tests

**Keeping background work reliable**

Add up the configured connections → **Fill every worker slot** → Confirm the queue still responds

PostgreSQL accepts a limited number of connections, which the installed services must share.
These tests compare the total those services may open with the packaged limit. They also
keep every worker slot busy and check that the queue can still be read. Otherwise, a busy
dispatcher could lose sight of waiting work.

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

The worker fixture runs the real dispatcher, whose database settings reserve queue
connections separately from reaction work.

The [worker fixture](../README.md) runs the real dispatcher. Its
[database configuration](../../../src/dispatcher/dispatcher-database.ts) reserves
connections for queue operations separately from reaction work.

## How to run or test it

With `PG_TEST_URL` pointing to a disposable PostgreSQL service, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/workers/database/`.
