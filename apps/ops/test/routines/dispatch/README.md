# Routine worker handover

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Background workers](../../../README.md) › [Background worker tests](../../README.md) › [Routine worker checks](../README.md) › Routine worker handover

**Checking scheduled routines**

Two workers see one due time → **Tests break the leader's connection** → The next leader is checked

Two workers may notice the same due routine at the same moment. These tests check that only
the worker holding the database lock can act, including after a connection fails. A failure
could mean both workers claim the routine or neither takes over.

## What it is responsible for

Exercise the database lock and the scan that selects work under that lock.
Keep the existing startup checks for disabled scheduling.

## Main files

- [Leadership](../../routine-leadership.test.ts) checks worker handover after a connection fails.
- [Scans](routine-scan.test.ts) check which candidates are eligible.
- [Dispatch](../../routine-dispatch.test.ts) checks worker configuration and competing claims.

## How it connects

Test controls set the time and manage the database connections, while PostgreSQL provides
the lock. Startup checks also confirm how disabled scheduling behaves.

The [Ops worker](../../../src/README.md) uses PostgreSQL for the lock.
[Worker fixtures](../../support/README.md) control time and database connections.

## How to run or test it

Follow the [worker test setup](../README.md) and run
`nice -n 10 npx vitest run apps/ops/test/routines/dispatch --maxWorkers=1`.
