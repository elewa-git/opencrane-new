# Resolve one call

Collect the result of an administrator’s investigation into one unconfirmed call.

## What it is responsible for

Require evidence for the final charge or proof that the call was never sent. Show an
outstanding command until its result is confirmed.

## Main files

The [drawer](effect-resolution-drawer.component.ts) connects the [review
form](effect-resolution-drawer.component.html) to the current draft.

## How it connects

The [evidence list](../evidence/README.md) shows saved information. The [resolution
store](../../../../../../../state/models/spending/effects/README.md) checks and sends the
administrator’s decision.

## How to run or test it

Run the [page tests](../../spending.component.spec.ts) with the [Spending
suite](../../README.md#how-to-run-or-test-it).
