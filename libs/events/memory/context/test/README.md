# Saved turn examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Memory event checks](../../README.md) › [Memory references for a private turn](../README.md) › Saved turn examples

**Tracking facts in private chats**

Edit turn memory record choices → **Run pinned wire-value examples** → Verify writer checks in registry

Private chat records already saved must keep their meaning when the code changes. These
tests compare every action and both delivery kinds with separately written copies of the
stored names. A failure shows that a name may have been changed or added and needs review
before older records are put at risk.

## What it is responsible for

Use independent wire values so that changing or adding a name requires a review.

## Main files

[The examples](memory-context.test.ts) cover all actions and both kinds of delivery.

## How it connects

The checks use the local data validator. The [registry tests](../../../../../tests/events/memory/test/recorded-context.test.ts)
also verify the writer and conversation.

<details>
<summary>Technical details</summary>

These examples pin the [Memory record](../README.md) to its stored names.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/memory/context/test`.
