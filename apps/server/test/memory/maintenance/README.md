# Memory maintenance permissions

Check who may agree to the cost of scheduled Memory work and inspect its results.

## What it is responsible for

Tie consent to a member, an assistant and a paying group. Recheck access when reading
the history, including when the first page has already been shown.

## Main files

- [Binding checks](binding.test.ts) cover consent, changes to access and replay.

## How it connects

The [HTTP fixture](../../support/memory/http/README.md) records the setup in the event store.
The tests rebuild the PostgreSQL projection and compare it with the original reply.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/maintenance
```
