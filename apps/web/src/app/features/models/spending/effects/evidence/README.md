# Recorded evidence

[OpenCrane](../../../../../../../../../README.md) › [Applications](../../../../../../../../README.md) › [Web](../../../../../../../README.md) › [Website startup and styles](../../../../../../README.md) › [Website pages](../../../../../README.md) › [Website features](../../../../README.md) › [Models in the website](../../../README.md) › [Spending](../../README.md) › [Calls awaiting review](../README.md) › Recorded evidence

**Settling uncertain AI charges**

Open an uncertain call → **Read its recorded evidence** → Submit a supported decision

An administrator should see what was recorded about a call before settling it. This list
describes each saved entry in order to support that decision.

## What it is responsible for

Describe each saved entry without guessing a final charge or whether the provider received
the call.

## Main files

The [list](effect-evidence-list.component.ts) prepares the [evidence
rows](effect-evidence-list.component.html).

## How it connects

The review drawer supplies the current call, and the review store checks whether a decision
can be submitted.

The [resolution drawer](../resolution/README.md) supplies the current call. The [review
store](../../../../../../../state/models/spending/effects/README.md) checks whether a
decision can be submitted.

### Business logic

- The list never guesses a final charge.
- It also leaves open whether the provider received the call when the evidence does not say.

## How to run or test it

Run the [page tests](../../spending.component.spec.ts) with the [Spending
suite](../../README.md#how-to-run-or-test-it).
