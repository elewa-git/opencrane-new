# Cleanup after a correction or deletion

A fact disappears from a member's view before its old encryption keys
have all been removed. [Memory changes](../../README.md) tracks this work.

## What it is responsible for

Check the saved change, remove old keys and verify that search no longer
returns the old content. Keep the current replacement after a correction.
Recover interrupted work when the dispatcher starts.

## Main files

[The cleanup handler](memory-cleanup.ts) records completion on the original
scope. It can recover a missing job or retry one that failed.

## How it connects

[Ops](../../../../../apps/ops/README.md) supplies the queue and key directory.
[Projections](../../../../projections/README.md) identifies affected revisions.
The job checks search results through a separate PostgreSQL connection
before saving the result in the Event Store.

## How to run or test it

Use the [Ops test services](../../../../../apps/ops/README.md#how-to-run-or-test-it)
and run these checks from the repository root.

```sh
nice -n 10 npx vitest run apps/ops/test/memory/memory-cleanup.test.ts
nice -n 10 npx vitest run apps/ops/test/memory/memory-correction.test.ts
nice -n 10 npx vitest run apps/ops/test/memory/worker-memory-cleanup.test.ts
```
