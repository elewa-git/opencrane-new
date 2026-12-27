# Money card

[OpenCrane](../../../../../../../../../README.md) › [Applications](../../../../../../../../README.md) › [Web](../../../../../../../README.md) › [Website startup and styles](../../../../../../README.md) › [Website pages](../../../../../README.md) › [Website features](../../../../README.md) › [Models in the website](../../../README.md) › [Spending](../../README.md) › [Spending controls](../README.md) › Money card

**Managing the cost of AI work**

Load current spending → **Show one labelled amount** → Compare the budget summary

A figure means little without a label saying what it measures. This card shows one spending
amount with its label, in the same style across the budget summary.

## What it is responsible for

Display the supplied amount. The stored budget and reported usage remain with the Spending
store.

## Main files

The [money card](money-card.component.ts) supplies the labels and amounts to the [card
template](money-card.component.html).

## How it connects

The Spending page supplies the current figure, and the euro formatter keeps cents consistent
across the website.

The [Spending page](../../README.md) supplies the current figures. The [euro
formatter](../../../../../../../state/models/spending-money.ts) keeps cents consistent
across the website.

### Business logic

- The card only displays the amount it receives. Stored budgets and reported usage remain
  with the Spending store.

## How to run or test it

Run the [page tests](../../spending.component.spec.ts) with the [Spending
suite](../../README.md#how-to-run-or-test-it).
