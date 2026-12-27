# Cleanup after a correction or deletion

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Memory cleanup](../README.md) › Cleanup after a correction or deletion

**Forgetting or correcting a fact**

Fact leaves the member's view → **Remove keys and check search** → Save the cleanup result

A forgotten fact leaves the member's view before all of its old encryption keys are gone.
This source folder holds the job that finishes the work and checks that search no longer
returns the old content. It also picks up interrupted jobs when the dispatcher starts.

## What it is responsible for

Check the saved change, remove old keys and verify that search no longer
returns the old content. Keep the current replacement after a correction.
Recover interrupted work when the dispatcher starts.

## Main files

[The cleanup handler](memory-cleanup.ts) records completion on the original
scope. [Recovery](cleanup-recovery.procedure.ts) restores a missing job or retries one that failed.
[Key removal](key-removal.procedure-step.ts) chooses the old revisions and destroys their keys.
[Change checks](cleanup-changes.logic.ts) recognise saved changes and finished cleanup.
[Models](models/README.md) describe the change being cleaned up.

## How it connects

[Ops](../../../../apps/ops/README.md) supplies the queue and key directory.
[Projections](../../../projections/README.md) identifies affected revisions.
The job checks search results through a separate PostgreSQL connection
before saving the result in the Event Store.

### Business logic

- A correction keeps its current replacement while older keys are removed.

<details>
<summary>Technical details</summary>

A fact disappears from a member's view before its old encryption keys
have all been removed. [Memory cleanup](../README.md) tracks this work.

</details>

## How to run or test it

Use the [Ops test services](../../../../apps/ops/README.md#how-to-run-or-test-it)
and run these checks from the repository root.

```sh
nice -n 10 npx vitest run apps/ops/test/memory/memory-cleanup.test.ts
nice -n 10 npx vitest run apps/ops/test/memory/memory-correction.test.ts
nice -n 10 npx vitest run apps/ops/test/memory/worker-memory-cleanup.test.ts
```
