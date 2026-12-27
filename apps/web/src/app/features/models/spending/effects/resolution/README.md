# Resolve one call

[OpenCrane](../../../../../../../../../README.md) › [Applications](../../../../../../../../README.md) › [Web](../../../../../../../README.md) › [Website startup and styles](../../../../../../README.md) › [Website pages](../../../../../README.md) › [Website features](../../../../README.md) › [Models in the website](../../../README.md) › [Spending](../../README.md) › [Calls awaiting review](../README.md) › Resolve one call

**Settling uncertain AI charges**

Read the recorded evidence → **Enter the investigation result** → See the confirmed outcome

Once an administrator has investigated an uncertain call, the answer needs recording. This
drawer collects either the final charge or proof that the call was never sent.

## What it is responsible for

Require evidence for the final charge or proof that the call was never sent. Show an
outstanding command until its result is confirmed.

## Main files

The [drawer](effect-resolution-drawer.component.ts) connects the [review
form](effect-resolution-drawer.component.html) to the current draft.

## How it connects

The review store checks the administrator's entry and sends the decision.

The [evidence list](../evidence/README.md) shows saved information. The [resolution
store](../../../../../../../state/models/spending/effects/README.md) checks and sends the
administrator’s decision.

### Business logic

```mermaid
flowchart TD
  decision{"Does the evidence support a decision?"} -->|Yes| yesPath["Submit the charge or proof it was unsent"]
  decision -->|No| noPath["Keep the call under review"]
```

- Both outcomes require evidence.
- A submitted command stays visible until its result is confirmed.

## How to run or test it

Run the [page tests](../../spending.component.spec.ts) with the [Spending
suite](../../README.md#how-to-run-or-test-it).
