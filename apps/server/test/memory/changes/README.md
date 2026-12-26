# Saving and forgetting facts

Exercise the Memory HTTP commands that create a fact or withdraw it.

## What it is responsible for

Check that a second request sees the first result when a reply is lost.
Keep a forgotten fact hidden while the worker finishes removing its key.

## Main files

- [Remember](remember.test.ts) covers sources, duplicate commands and crash recovery.
- [Contention](contention.test.ts) checks that one member cannot block other writers.
- [History](lineage.test.ts) keeps dependencies and expiry dates across revisions.
- [Forget](forget.test.ts) checks private removals, receipts and access changes.
- [Shared facts](shared-forget.test.ts) cover team grants, locks and cleanup after a restart.

## How it connects

The [HTTP fixture](../../support/memory/http/README.md) starts Server with a temporary key directory.
Tests read back the events and rebuild the projection to check what remains visible.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/changes
```
