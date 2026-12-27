# Projector startup tests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Background worker tests](../README.md) › Projector startup tests

**Checking table updates**

Operator chooses a worker → **Tests record its startup** → Table order is compared

Each worker command should prepare the right tables before it begins reading events. These
tests check the selection, the order and what happens when setup fails. A failure could mean
a table is left out, updated in the wrong order or prepared without the expected database
lock.

## What it is responsible for

Check the [worker commands](../../src/worker/README.md) against the expected
table names. Keep the table order the same during setup and polling. Check that the
database lock covers private Memory setup and ends before budget preparation.

## Main files

[Startup tests](startup.test.ts) record calls to the database and projection
runner. They cancel the worker on the first poll and check the order in which
it finishes the rest of that batch.

## How it connects

The projector uses its real table definitions here, but its storage calls are replaced. The
replay tests check interrupted reads against live services.

The [projector](../../src/projector/README.md) uses the real table definitions.
These tests replace the runner's storage calls. The [replay tests](../replay/README.md)
check interrupted reads against live services.

## How to run or test it

Run the following from the repository root without a database.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/projector/
```
