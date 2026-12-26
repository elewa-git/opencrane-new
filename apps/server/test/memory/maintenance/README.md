# Memory maintenance permissions

Check who may agree to the cost of scheduled Memory work and inspect its results.

## What it is responsible for

Tie consent to a member, an assistant and a paying group. Recheck access when reading
the history, including when the first page has already been shown. Before granting a
nightly allowance, check that the consent, facts and time window are still current.

## Main files

- [Binding checks](binding.test.ts) cover consent, changes to access and replay.
- [Preparation checks](memory-maintenance-preparation.test.ts) cover competing requests,
  missing providers and recovery of an allowance when the first reply goes missing.

## How it connects

The [HTTP fixture](../../support/memory/http/README.md) records the setup in the event store.
The [maintenance service](../../../../../libs/memory/maintenance/README.md)
checks the stored intent and asks the budget writer for an allowance. The tests rebuild
the PostgreSQL projection and compare the
[history page](../../../../../libs/memory/maintenance-history/README.md)
with the original reply.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/maintenance
```
