# Unresolved calls

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Model use in the browser](../../README.md) › [Spending checks](../README.md) › Unresolved calls

**Checking model spending**

Find an uncertain call → **Record evidence and decide** → Confirm the saved decision

Sometimes a model call ends without a final charge. Someone needs to review what is known
before the call can be resolved. This part keeps their evidence in a draft and follows the
one decision they submit.

## What it is responsible for

Keep evidence in the current draft. Submit one decision and check its original reference
after a missing reply. A missing charge alone cannot prove that a call was never sent.

## Main files

The [review rules](effect-rules.ts) explain the saved outcome. The [resolution
store](effect-resolution.store.ts) follows the draft and any outstanding decision.

## How it connects

The review drawer collects the evidence and decision for the call chosen on the Spending
page.

The [Spending store](../spending.store.ts) supplies the selected call. The [review
drawer](../../../../src/app/features/models/spending/effects/resolution/effect-resolution-drawer.component.ts)
collects a decision and its evidence.

### Business logic

- A missing charge alone never proves that a call was unsent.
- If the reply to a submitted decision is lost, its original reference is checked.

## How to run or test it

Run the [rule tests](effect-rules.spec.ts) and [resolution
tests](effect-resolution.store.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
