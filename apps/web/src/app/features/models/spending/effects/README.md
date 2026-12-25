# Calls awaiting review

Help administrators inspect a call whose final cost is still uncertain.

## What it is responsible for

Keep listed charges separate from work waiting for evidence. Open the selected call before
offering any decision.

## Main files

The [list](held-effects-list.component.ts) opens the [review drawer](resolution/README.md).
The [evidence list](evidence/README.md) explains what is already known.

## How it connects

The [Spending page](../README.md) supplies the calls. The [review
store](../../../../../../state/models/spending/effects/README.md) follows decisions by their
original references.

## How to run or test it

Run the [page tests](../spending.component.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
