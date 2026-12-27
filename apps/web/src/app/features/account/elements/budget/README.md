# Member budget card

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Personal settings](../../README.md) › [Personal account controls](../README.md) › Member budget card

**Keeping track of spending**

Open the Account page → **Read the monthly budget** → Check personal plan limits

Before starting more work, a member may want to know how much of the monthly budget is left.
This card shows their own spending, the limit that applies to them and the date it resets.
Other people may share that limit.

## What it is responsible for

Display checked euro amounts and the reset date. Clear the card when
the live connection closes or the signed-in member changes.

## Main files

The [card](account-budget.component.ts) listens for access refusals.
The [template](account-budget.component.html) distinguishes a missing limit
from a missing connection.

## How it connects

The Account page shows this card to the signed-in member, who can read the figures there but
cannot change a limit or approve spending.

The [budget store](../../../../../../state/account/account-budget.store.ts)
opens the [live connection](../../../../../../state/connection/README.md).
The card never changes a limit or approves spending.

### Business logic

```mermaid
flowchart TD
  decision{"Is the live connection open?"} -->|Yes| yesPath["Show current amounts"]
  decision -->|No| noPath["Clear the card"]
```

- The amounts clear when the live connection closes or the signed-in member changes.
- A missing limit and a missing connection have different messages, so the member can tell
  which one applies.

## How to run or test it

Run the [control tests](../README.md#how-to-run-or-test-it). The
[budget tests](account-budget.component.spec.ts) check live updates,
member changes and refused subscriptions.
