# Spending controls

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Models in the website](../../README.md) › [Spending](../README.md) › Spending controls

**Managing the cost of AI work**

Load the checked amounts → **Show them in shared controls** → Review a budget or call

Spending figures appear in several parts of one page and should look the same each time.
These shared controls display them, starting with a card that shows and explains a single
amount.

## What it is responsible for

Show amounts the page has already checked. Keep budget changes and call reviews with the
stores that own them.

## Main files

The [money card](money/README.md) presents one amount and its explanation.

## How it connects

The Spending page supplies the values, and a shared formatter controls how euros appear.

The [Spending page](../README.md) supplies the values and the shared euro formatter controls
the currency display.

### Business logic

- These controls show only amounts the page has already checked.
- Budget changes and call reviews stay with the stores that own them.

## How to run or test it

Run the [page tests](../spending.component.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
