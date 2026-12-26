# Money card

Show one spending figure and its label consistently across the budget summary.

## What it is responsible for

Display the supplied amount. The stored budget and reported usage remain with the Spending
store.

## Main files

The [money card](money-card.component.ts) supplies the labels and amounts to the [card
template](money-card.component.html).

## How it connects

The [Spending page](../../README.md) supplies the current figures. The [euro
formatter](../../../../../../../state/models/spending-money.ts) keeps cents consistent
across the website.

## How to run or test it

Run the [page tests](../../spending.component.spec.ts) with the [Spending
suite](../../README.md#how-to-run-or-test-it).
