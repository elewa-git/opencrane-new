# Conversation controls

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › Conversation controls

**Managing an open conversation**

Open a menu or review → **Confirm the choice** → Check the saved result

Someone may have an attachment menu open in one chat and a question about closing another.
The website keeps each menu, detail and review with the conversation it came from, which
helps prevent a choice being applied to the wrong chat.

## What it is responsible for

Track each control separately. Ask for confirmation before closing a chat
and check the saved result before the member retries a lost reply.

## Main files

The [chat controls](chat-controls.store.ts) handle disclosure, attachments
and usage. The [close review](close-review.store.ts) keeps a
[pending command](close-review.types.ts) for the selected conversation.

## How it connects

The message controls and workspace present each choice, and the store checks the server's
response.

The [message controls](../../../src/app/features/conversations/elements/README.md)
and the [workspace](../../../src/app/features/conversations/workspace/README.md)
present each choice. The store checks Server’s response.

### Business logic

```mermaid
flowchart TD
  decision{"Does the member confirm closing?"} -->|Yes| yesPath["The close request is sent"]
  decision -->|No| noPath["The chat stays open"]
```

- A chat closes only after the member confirms.
- If the reply is lost, the saved result is checked before the member retries.

## How to run or test it

Run the [close checks](close-review.store.spec.ts) with the message control tests.
