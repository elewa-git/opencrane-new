# Model use in the browser

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website state](../README.md) › Model use in the browser

**Managing AI models and costs**

Choose available models → **Check access and spending** → Review unresolved calls

An organisation needs to know who can use its AI models and what they have cost. This part
of the website gathers the information behind the model settings and spending screens.
Amounts appear in euros with two decimal places.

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

The model and spending screens decide when to read this information, and the server decides
whether the current member may see it.

The [screens](../../src/app/features/models/README.md) choose when to read this data.
[Protocol](../../../../libs/protocol/models/README.md) checks each response.
The [server](../../../server/README.md) decides whether the current member has access.

### Business logic

- Shared assistants need their own grant for a model.
- Decisions about unresolved calls stay separate from the spending totals.

## How to run or test it

Run the [provider tests](providers/README.md#how-to-run-or-test-it) and
[Spending tests](spending/README.md#how-to-run-or-test-it) from the repository root.
