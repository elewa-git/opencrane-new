# Routine worker handover

Check which worker can act when two workers see the same due time.

## What it is responsible for

Exercise the database lock and the scan that selects work under that lock.
Keep the existing startup checks for disabled scheduling.

## Main files

- [Leadership](../../routine-leadership.test.ts) checks worker handover after a connection fails.
- [Scans](../../routine-scan.test.ts) check which candidates are eligible.
- [Dispatch](../../routine-dispatch.test.ts) checks worker configuration and competing claims.

## How it connects

The [Ops worker](../../../src/README.md) uses PostgreSQL for the lock.
[Worker fixtures](../../support/README.md) control time and database connections.

## How to run or test it

Follow the [worker test setup](../README.md) and run
`nice -n 10 npx vitest run apps/ops/test/routines/dispatch --maxWorkers=1`.
