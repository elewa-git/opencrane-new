# Ownership changes

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [People state and requests](../README.md) › Ownership changes

**Managing organisation ownership**

Read the owner list → **Review the ownership change** → Check the new list

Ownership may change while someone is reviewing it. This part ties an appointment or
step-down to the list the owner saw, so the decision can be checked against that same
version.

## What it is responsible for

Retain one command ID and the reviewed list position until the outcome is clear. Refresh
the list after a conflict and clear owner details after lost access.

## Main files

[OwnershipStore](ownership.store.ts) tracks the review. [Ownership
requests](ownership-api.ts) read the list and recover a change.
[Outcomes](ownership.types.ts) keep a refusal separate from an unconfirmed result.

## How it connects

The ownership screen uses it to show the review and its outcome while managing keyboard
focus.

The [screen](../../../src/app/features/people/ownership/README.md) handles keyboard focus.
[Protocol](../../../../../libs/protocol/people/ownership/README.md) checks the request and
receipt.

### Business logic

```mermaid
flowchart TD
  decision{"Has the list changed?"} -->|Yes| yesPath["Refresh after conflict"]
  decision -->|No| noPath["Check the outcome"]
```

- The original request and reviewed list position are kept until the outcome is clear.
- A conflict refreshes the list.
- Lost access clears owner details.
- An incomplete receipt remains unconfirmed.

## How to run or test it

Run the [People tests](../README.md#how-to-run-or-test-it). [Store
tests](ownership.store.spec.ts) follow a review. [Request tests](ownership-api.spec.ts)
keep incomplete transfer receipts unconfirmed.
