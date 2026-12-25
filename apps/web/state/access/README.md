# Shared grant choices

Give model and tool editors the same way to describe an access change.

## What it is responsible for

Use the request contract to name recipients and actions. Use the receipt to
identify a saved grant or removal. A local selection grants no permission.

## Main files

[Grants](grant.types.ts) describes recipients, operations and responses.
[Resources](resource.types.ts) identifies what a member or group may use.
The [review values](../../../../libs/protocol/people/inventory/src/review-values.ts)
distinguish missing tool details from unconfirmed membership or grants.

## How it connects

[Model access](../models/providers/access/README.md) and
[tool access](../tools/access/README.md) use the same actions and receipts.
The [directory](../people/README.md) uses the resource names to explain a grant.
[Protocol](../../../../libs/protocol/models/access/README.md) checks access replies.

## How to run or test it

Run the [provider checks](../models/providers/access/README.md#how-to-run-or-test-it)
and [directory checks](../people/README.md#how-to-run-or-test-it).
