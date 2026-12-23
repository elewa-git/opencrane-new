# Models in the website

Owners and admins choose how to pay for model calls and check what those calls cost.

## What it is responsible for

- Show the organisation's spending limits and recorded charges.
- Let an admin review a call that still needs evidence.
- Keep provider setup available beside the budget that will pay for calls.

## Main files

The [Spending page](spending/README.md) displays limits and opens a review for one call.
The [provider controls](../../models/README.md) let an admin check a connection
and manage access to models.

## How it connects

The [organisation menu](../organisation/README.md) opens Spending and Models.
[Server](../../../../../server/README.md) checks permissions and records changes.
Both pages also use [shared controls](../../elements/README.md).

## How to run or test it

Run the [Spending tests](spending/README.md#how-to-run-or-test-it) from the repository root.
