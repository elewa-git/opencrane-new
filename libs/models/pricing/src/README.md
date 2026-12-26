# Pricing calculations

Choose the tariff that applies to a saved model call.

## What it is responsible for

Keep earlier tariffs readable, reject invalid counts and round only the final
charge. The caller owns the reservation and the saved receipt.

## Main files

[pricing.ts](pricing.ts) lists the model prices, selects the input tier and
prices each category of tokens.

## How it connects

[Model selection](../../main/src/selection/README.md) uses the active list.
[Spending](../../main/src/budgets/README.md) checks earlier receipts.
Both import [model pricing](../README.md) directly.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/models-pricing` from the repository root.
