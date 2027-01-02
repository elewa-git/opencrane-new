# Reading recorded facts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Facts recorded for an assistant](../README.md) › Reading recorded facts

**Checking facts an assistant received**

Receive the turn's saved events → **Rebuild and check its facts** → Tell the caller the result

An assistant may want to rely on a fact it received earlier, although that fact could have
changed since. This code replays the saved history to find which revisions the turn received
and whether they still hold.

## What it is responsible for

Tell a caller which revisions a turn received and whether they still hold.
The caller must still check the member’s permission.

## Main files

- [memory-context-fold.ts](memory-context-fold.ts) applies one recorded turn event.
- [Turn state](memory-context-fold.types.ts) names the evidence kept during replay.
- [Revision metadata](memory-lineage.types.ts) describes facts and their supporting revisions.
- [memory-lineage.ts](memory-lineage.ts) follows the facts that support a revision.

## How it connects

A caller supplies the events or revision details and uses the answer before relying on the
fact.

[Events](../../../events/README.md) describes each write and turn record.
[Projections](../../../projections/README.md) decides which write replaces an
earlier revision. A caller supplies the events or the projected metadata.

### Business logic

- Each fact is followed back through the revisions that support it.
- A valid revision gives no permission by itself, so the caller must still check the
  member's rights.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
