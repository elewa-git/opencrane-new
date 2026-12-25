# Spending limits

Keep confirmed limits and the administrator’s draft separate while charges change.

## What it is responsible for

Send whole euro cents for one selected budget. A failed choice lookup must not replace a
saved zero or move a draft to a different payer.

## Main files

The [budget store](budget.store.ts) follows the original save. The [editor
store](budget-limit.store.ts) keeps the [draft and its status](budget-limit.types.ts).

## How it connects

The [limit
editor](../../../../src/app/features/models/spending/limits/budget-limit-editor.component.ts)
supplies typed amounts. The [spending requests](../requests/spending-reads.ts) check the server
reply.

## How to run or test it

Run the [editor tests](budget-limit.store.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
