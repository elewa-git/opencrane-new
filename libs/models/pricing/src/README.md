# Pricing calculations

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model pricing](../README.md) › Pricing calculations

**Charging for model calls**

Find the recorded price list → **Price each token type** → Round the final charge

A usage report only makes sense beside the prices that applied when the call was made. This
code finds the recorded price list, picks the right input tier and adds up the cost of each
type of token.

## What it is responsible for

Keep earlier tariffs readable, reject invalid counts and round only the final
charge. The caller owns the reservation and the saved receipt.

## Main files

[pricing.ts](pricing.ts) lists the model prices, selects the input tier and
prices each category of tokens.

## How it connects

Model selection reads the active list, while the spending code uses earlier lists to check
older receipts.

[Model selection](../../main/src/selection/README.md) uses the active list.
[Spending](../../main/src/budgets/README.md) checks earlier receipts.
Both import [model pricing](../README.md) directly.

### Business logic

```mermaid
flowchart TD
  decision{"Are the token counts valid?"} -->|Yes| yesPath["Price the call"]
  decision -->|No| noPath["Reject the counts"]
```

- Earlier price lists stay readable so that older calls can still be checked.
- Invalid token counts are rejected, and only the final charge is rounded.
- The caller remains responsible for the reservation and the saved receipt.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/models-pricing` from the repository root.
