# Shared grant choices

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website state](../README.md) › Shared grant choices

**Giving people access to models and tools**

Choose a person or group → **Describe the access change** → Check the saved receipt

An administrator may give one colleague a model and another a tool. Both editors need the
same words for who receives access, what they may use and what is being changed. Sharing
those words helps each saved change mean the same thing on both screens.

## What it is responsible for

Use the request contract to name recipients and actions. Use the receipt to
identify a saved grant or removal. A local selection grants no permission.

## Main files

[Grants](grant.types.ts) describes recipients, operations and responses.
[Resources](resource.types.ts) identifies what a member or group may use.
The [review values](../../../../libs/protocol/people/inventory/src/review-values.ts)
distinguish missing tool details from unconfirmed membership or grants.

## How it connects

The model and tool editors use these actions and receipts, and the directory uses the same
names to explain a grant.

[Model access](../models/providers/access/README.md) and
[tool access](../tools/access/README.md) use the same actions and receipts.
The [directory](../people/README.md) uses the resource names to explain a grant.
[Protocol](../../../../libs/protocol/models/access/README.md) checks access replies.

### Business logic

```mermaid
flowchart TD
  decision{"Has the server returned a receipt?"} -->|Yes| yesPath["The saved change can be identified"]
  decision -->|No| noPath["The change is not yet confirmed"]
```

- Selecting something on screen grants no permission.
- A receipt identifies the saved grant or removal.
- Missing tool details are kept distinct from membership or grants that could not be
  confirmed.

## How to run or test it

Run the [provider checks](../models/providers/access/README.md#how-to-run-or-test-it)
and [directory checks](../people/README.md#how-to-run-or-test-it).
