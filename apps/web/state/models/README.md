# Model use in the browser

Use this folder for the data behind the organisation's model settings and spending.

## What it is responsible for

- Check model access, including the grants that shared assistants need.
- Read the amounts that the organisation has spent.
- Keep the decisions about unresolved calls separate from the totals.

## Main files

[Providers](providers/README.md) checks the grants and assignments of enabled models.

[Spending](spending/README.md) checks the budget, the list of calls and
the evidence for the one call an admin selects.

[The euro formatter](spending-money.ts) displays whole cents with two decimal
places. Account balances, chat limits and spending reviews use the same format.

## How it connects

The [screens](../../src/app/features/models/README.md) choose when to read this data.
[Protocol](../../../../libs/protocol/main/README.md) checks each response.
The [server](../../../server/README.md) decides whether the current member has access.

## How to run or test it

Run the [provider tests](providers/README.md#how-to-run-or-test-it) and
[Spending tests](spending/README.md#how-to-run-or-test-it) from the repository root.
