# Calls awaiting review

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Models in the website](../../README.md) › [Spending](../README.md) › Calls awaiting review

**Settling uncertain AI charges**

A call ends without a final cost → **Inspect the waiting call** → Record the charge or non-delivery

Sometimes a model call finishes without a confirmed cost. This list helps administrators
find those calls and look at what is known before they decide anything.

## What it is responsible for

Keep listed charges separate from work waiting for evidence. Open the selected call before
offering any decision.

## Main files

The [list](held-effects-list.component.ts) opens the [review drawer](resolution/README.md).
The [evidence list](evidence/README.md) explains what is already known.

## How it connects

The Spending page supplies the calls, and choosing one opens its review drawer.

The [Spending page](../README.md) supplies the calls. The [review
store](../../../../../../state/models/spending/effects/README.md) follows decisions by their
original references.

### Business logic

```mermaid
flowchart TD
  decision{"Is the final cost known?"} -->|Yes| yesPath["List the charge"]
  decision -->|No| noPath["Keep for review"]
```

- Listed charges stay separate from work waiting for evidence.
- A call must be opened before any decision is offered.
- Decisions are followed by their original references.

## How to run or test it

Run the [page tests](../spending.component.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
