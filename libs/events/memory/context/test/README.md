# Saved turn examples

These examples pin the [Memory record](../README.md) to its stored names.

## What it is responsible for

Use independent wire values so that changing or adding a name requires a review.

## Main files

[The examples](memory-context.test.ts) cover all actions and both kinds of delivery.

## How it connects

The checks use the local data validator. The [registry tests](../../../../../tests/events/memory/test/recorded-context.test.ts)
also verify the writer and conversation.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/memory/context/test`.
