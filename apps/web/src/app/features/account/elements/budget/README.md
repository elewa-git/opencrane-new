# Member budget card

Show the member’s own monthly spending and the limit that applies to them.
Other people may share that limit.

## What it is responsible for

Display checked euro amounts and the reset date. Clear the card when
the live connection closes or the signed-in member changes.

## Main files

The [card](account-budget.component.ts) listens for access refusals.
The [template](account-budget.component.html) distinguishes a missing limit
from a missing connection.

## How it connects

The [budget store](../../../../../../state/account/account-budget.store.ts)
opens the [live connection](../../../../../../state/connection/README.md).
The card never changes a limit or approves spending.

## How to run or test it

Run the [control tests](../README.md#how-to-run-or-test-it). The
[budget tests](account-budget.component.spec.ts) check live updates,
member changes and refused subscriptions.
