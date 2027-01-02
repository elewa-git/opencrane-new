# Spending limits

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Model use in the browser](../../README.md) › [Spending checks](../README.md) › Spending limits

**Controlling model spending**

Choose a budget → **Edit its limit** → Check the saved amount

An administrator may be typing a new limit while charges are still coming in. This part
keeps the confirmed limit apart from the draft, so the two amounts are not confused. Limits
are sent in whole euro cents for one selected budget.

## What it is responsible for

Send whole euro cents for one selected budget. A failed choice lookup must not replace a
saved zero or move a draft to a different payer.

## Main files

The [budget store](budget.store.ts) follows the original save. The [editor
store](budget-limit.store.ts) keeps the [draft and its status](budget-limit.types.ts).

## How it connects

The limit editor passes in the typed amount and shows whether the save was confirmed.

The [limit
editor](../../../../src/app/features/models/spending/limits/budget-limit-editor.component.ts)
supplies typed amounts. The [spending requests](../requests/spending-reads.ts) check the server
reply.

### Business logic

- A failed lookup of budget choices leaves a saved zero in place and keeps the draft with
  its original payer.

## How to run or test it

Run the [editor tests](budget-limit.store.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
