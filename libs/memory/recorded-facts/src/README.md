# Reading recorded facts

Check the saved history before an assistant relies on a fact from an earlier delivery.

## What it is responsible for

Tell a caller which revisions a turn received and whether they still hold.
The caller must still check the member’s permission.

## Main files

- [memory-context-fold.ts](memory-context-fold.ts) applies one recorded turn event.
- [Turn state](memory-context-fold.types.ts) names the evidence kept during replay.
- [Revision metadata](memory-lineage.types.ts) describes facts and their supporting revisions.
- [memory-lineage.ts](memory-lineage.ts) follows the facts that support a revision.

## How it connects

[Events](../../../events/README.md) describes each write and turn record.
[Projections](../../../projections/README.md) decides which write replaces an
earlier revision. A caller supplies the events or the projected metadata.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
