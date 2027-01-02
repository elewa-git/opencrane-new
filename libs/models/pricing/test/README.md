# Model price examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model pricing](../README.md) › Model price examples

**Charging for model calls**

Work out expected charges → **Compare calculated prices** → Check invalid usage and retired models

A small pricing mistake would be repeated on every call that uses the same price list. These
tests compare the calculated charges with euro amounts worked out independently, including
the first token that moves a call into the higher input tier. A failure could mean that
calls are overcharged or undercharged, invalid usage is accepted, or a retired model is
handled wrongly.

## What it is responsible for

Verify both input tiers, cache charges, invalid usage and retired models.

## Main files

[pricing.test.ts](pricing.test.ts) tests a worked example and the supported
tariffs, including the first token above the short tier.

## How it connects

Developers can run these examples after a price change without contacting a provider or
writing to a budget.

The tests exercise [model pricing](../src/pricing.ts) without a live provider
or a budget writer. See the [package guide](../README.md) for the callers.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/pricing/test` from the repository root.
