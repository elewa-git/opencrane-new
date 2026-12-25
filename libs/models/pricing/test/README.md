# Model price examples

Check the charges against independently calculated euro amounts.

## What it is responsible for

Verify both input tiers, cache charges, invalid usage and retired models.

## Main files

[pricing.test.ts](pricing.test.ts) tests a worked example and the supported
tariffs, including the first token above the short tier.

## How it connects

The tests exercise [model pricing](../src/pricing.ts) without a live provider
or a budget writer. See the [package guide](../README.md) for the callers.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/pricing/test` from the repository root.
