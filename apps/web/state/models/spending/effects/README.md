# Unresolved calls

Review a call whose final charge is still uncertain.

## What it is responsible for

Keep evidence in the current draft. Submit one decision and check its original reference
after a missing reply. A missing charge alone cannot prove that a call was never sent.

## Main files

The [review rules](effect-rules.ts) explain the saved outcome. The [resolution
store](effect-resolution.store.ts) follows the draft and any outstanding decision.

## How it connects

The [Spending store](../spending.store.ts) supplies the selected call. The [review
drawer](../../../../src/app/features/models/spending/effects/resolution/effect-resolution-drawer.component.ts)
collects a decision and its evidence.

## How to run or test it

Run the [rule tests](effect-rules.spec.ts) and [resolution
tests](effect-resolution.store.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
