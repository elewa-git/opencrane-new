# Projector startup tests

These tests check which tables each worker command selects, when it starts
reading events and what happens if setup fails.

## What it is responsible for

Check the [worker commands](../../src/worker/README.md) against the expected
table names. Keep the table order the same during setup and polling. Check that the
database lock covers private Memory setup and ends before budget preparation.

## Main files

[Startup tests](startup.test.ts) record calls to the database and projection
runner. They cancel the worker on the first poll and check the order in which
it finishes the rest of that batch.

## How it connects

The [projector](../../src/projector/README.md) uses the real table definitions.
These tests replace the runner's storage calls. The [replay tests](../replay/README.md)
check interrupted reads against live services.

## How to run or test it

Run the following from the repository root without a database.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/projector/
```
