# Provider reply examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Provider replies](../README.md) › Provider reply examples

**Managing model providers**

Create a sample provider reply → **Check its progress or refusal** → Correct any misread reason

An administrator may be able to choose a model that still needs a price before it can be
tested. These examples keep those two situations separate and also cover services, receipts
and unfamiliar refusals. A failure could mean that a missing price is mistaken for a refused
choice, or that progress is misread.

## What it is responsible for

Check services, progress fields and refusal reasons. Keep a missing price
separate from a refusal to choose a model.

## Main files

[Provider reply tests](provider-replies.test.ts) cover services, receipts and
known and unfamiliar refusals. [Usage tests](../../usage/test/README.md) cover
the target and state of a model choice.

## How it connects

Maintainers run the examples against the reply checks in memory, without connecting to a
provider.

The [reply checks](../src/README.md) run in memory without a provider connection.

<details>
<summary>Technical details</summary>

A test can require a price even when a model choice does not.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/providers/test` at the root.
