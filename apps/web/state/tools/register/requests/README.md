# Requests for an app

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Tool requests and drafts](../../README.md) › [Integration register and requests](../README.md) › Requests for an app

**Requesting a missing app**

Ask for an app → **Record the administrator's decision** → See the linked app or refusal

When an app is missing, a member can ask for it and an administrator can respond. This part
tracks the request and the decision, so the member can see a reviewed app or the reason for
a refusal.

## What it is responsible for

Keep a member’s requests separate from the organisation queue. A decision can link a
reviewed app or explain a refusal. It gives no additional tool permissions.

## Main files

The [request store](addon-requests.store.ts) checks form values and saved replies before
updating the list.

The [decision choices](addon-decision.types.ts) come from the checked request contract.

## How it connects

The request panel passes in the form values, and saved replies are checked before the list
is updated.

The [request panel](../../../../src/app/features/tools/elements/requests/README.md) passes
form values and focus controls. [Protocol](../../../../../../libs/protocol/tools/addons/README.md)
checks the decision and the selected app reference.

### Business logic

- A member's requests stay separate from the organisation's queue.
- The decision gives no additional tool permissions.

## How to run or test it

Run the [draft tests](addon-requests.store.spec.ts) with the [tool store
suite](../../README.md#how-to-run-or-test-it).
