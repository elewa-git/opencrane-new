# Saving and forgetting facts

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Memory request fixtures](../README.md) › Saving and forgetting facts

**Managing saved facts**

Choose a fact to keep or remove → **Save or forget it once** → Check what remains visible

People need to trust that a fact is saved once and disappears from view when they ask to
forget it. These tests repeat requests after a lost reply, restart interrupted work and let
several members write together. A failure could mean a duplicate fact, a forgotten fact that
is still visible or one member holding up everyone else.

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

The tests call Server over HTTP, then read back the saved events and rebuild the visible
list to confirm the result.

The [HTTP fixture](../../support/memory/http/README.md) starts Server with a temporary key directory.
Tests read back the events and rebuild the projection to check what remains visible.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/changes
```
