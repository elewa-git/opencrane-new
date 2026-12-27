# Tracking a forgotten fact

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Memory requests and saved facts](../README.md) › Tracking a forgotten fact

**Looking after saved facts**

Review a fact → **Confirm its removal** → Follow the cleanup

A member may decide that a saved fact should be forgotten. The website follows the request
until the change is confirmed, and only then hides the fact from the list. Cleanup is a
separate stage that may finish later.

## What it is responsible for

Keep the command id and target together without saving the text. Hide a
fact only after confirming the next revision. A delayed reply cannot
return completed cleanup to a pending state.

## Main files

[The store](memory-forget.store.ts) sends the first command and checks
its status. [Review states](memory-forget.types.ts) describe when the
dialog can close and what the member can do next.

## How it connects

The review dialog passes in the chosen fact, and the Memory panel uses the confirmed result
to remove its row.

The [review dialog](../../../src/app/features/memory/forget/README.md)
passes a target to the store. The [request helpers](../requests/README.md)
check each reply. The [panel](../README.md) removes the row or clears all
protected details when access ends.

### Business logic

- The request keeps its reference and target without saving the fact's text.
- A receipt must match the next revision before the fact is hidden.
- A delayed reply cannot move completed cleanup back to pending.
- Losing access clears all protected details.

## How to run or test it

Run the [dialog tests](../../../src/app/features/memory/forget/README.md#how-to-run-or-test-it)
for a matching receipt, lost replies and a late cleanup status.
