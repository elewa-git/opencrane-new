# Ownership changes

Review an appointment or step-down against the list the owner saw.

## What it is responsible for

Retain one command ID and the reviewed list position until the outcome is clear. Refresh
the list after a conflict and clear owner details after lost access.

## Main files

[OwnershipStore](ownership.store.ts) tracks the review. [Ownership
requests](ownership-api.ts) read the list and recover a change.
[Outcomes](ownership.types.ts) keep a refusal separate from an unconfirmed result.

## How it connects

The [screen](../../../src/app/features/people/ownership/README.md) handles keyboard focus.
[Protocol](../../../../../libs/protocol/people/ownership/README.md) checks the request and
receipt.

## How to run or test it

Run the [People tests](../README.md#how-to-run-or-test-it). [Store
tests](ownership.store.spec.ts) follow a review. [Request tests](ownership-api.spec.ts)
keep incomplete transfer receipts unconfirmed.
