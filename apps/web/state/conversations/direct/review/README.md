# Asking an assistant from a group chat

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Conversation state](../../README.md) › [Direct and group chat](../README.md) › Asking an assistant from a group chat

**Asking an assistant in a group chat**

Choose a saved message → **Confirm the audience and payer** → Wait for the assistant's reply

A colleague's message may raise a question an assistant could answer for the group. Before
asking, the participant sees who can receive the reply and which group pays.

## What it is responsible for

Limit the audience to people who could read the source message.
Keep the original request id if the reply is interrupted.

## Main files

The [review store](child-review.store.ts) checks the assistant and
audience. [Review types](child-review.types.ts) identify the message
and any request that still needs checking.

## How it connects

The review dialog uses these details to ask the member to confirm the audience.

The [page](../page.store.ts) supplies the selected conversation.
[Protocol](../../../../../../libs/protocol/conversations/children/README.md) checks
the reviewed audience, payer and allowance.
[Chat requests](../requests/README.md) check what the server accepted.
The [review dialog](../../../../src/app/features/conversations/direct/README.md)
asks the member to confirm the audience.

### Business logic

```mermaid
flowchart TD
  decision{"Could they read the source message?"} -->|Yes| yesPath["Consider them for the audience"]
  decision -->|No| noPath["Leave them out"]
```

- Only people who could read the source message can be in the audience, which excludes
  anyone who joined later.
- An interrupted request keeps its original id, so checking its status never starts the work
  twice.

## How to run or test it

Run the [review tests](child-review.store.spec.ts) with the
[direct chat checks](../README.md#how-to-run-or-test-it).
