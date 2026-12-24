# Recorded evidence

Show the available evidence about a call before an administrator resolves it.

## What it is responsible for

Describe each saved entry without guessing a final charge or whether the provider received
the call.

## Main files

The [list](effect-evidence-list.component.ts) prepares the [evidence
rows](effect-evidence-list.component.html).

## How it connects

The [resolution drawer](../resolution/README.md) supplies the current call. The [review
store](../../../../../../../state/models/spending/effects/README.md) checks whether a
decision can be submitted.

## How to run or test it

Run the [page tests](../../spending.component.spec.ts) with the [Spending
suite](../../README.md#how-to-run-or-test-it).
