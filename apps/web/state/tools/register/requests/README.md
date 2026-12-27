# Requests for an app

Track requests for a missing app and decisions made by an administrator.

## What it is responsible for

Keep a member’s requests separate from the organisation queue. A decision can link a
reviewed app or explain a refusal. It gives no additional tool permissions.

## Main files

The [request store](addon-requests.store.ts) checks form values and saved replies before
updating the list.

The [decision choices](addon-decision.types.ts) come from the checked request contract.

## How it connects

The [request panel](../../../../src/app/features/tools/elements/requests/README.md) passes
form values and focus controls. [Protocol](../../../../../../libs/protocol/tools/addons/README.md)
checks the decision and the selected app reference.

## How to run or test it

Run the [draft tests](addon-requests.store.spec.ts) with the [tool store
suite](../../README.md#how-to-run-or-test-it).
