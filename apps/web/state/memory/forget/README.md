# Tracking a forgotten fact

Follow one removal after the member has reviewed a fact and its revision.

## What it is responsible for

Keep the command id and target together without saving the text. Hide a
fact only after confirming the next revision. A delayed reply cannot
return completed cleanup to a pending state.

## Main files

[The store](memory-forget.store.ts) sends the first command and checks
its status. [Review states](memory-forget.types.ts) describe when the
dialog can close and what the member can do next.

## How it connects

The [review dialog](../../../src/app/features/memory/forget/README.md)
passes a target to the store. The [request helpers](../requests/README.md)
check each reply. The [panel](../README.md) removes the row or clears all
protected details when access ends.

## How to run or test it

Run the [dialog tests](../../../src/app/features/memory/forget/README.md#how-to-run-or-test-it)
for a matching receipt, lost replies and a late cleanup status.
