# Conversation controls

Keep each open menu, detail and review with the conversation that opened it.

## What it is responsible for

Track each control separately. Ask for confirmation before closing a chat
and check the saved result before the member retries a lost reply.

## Main files

The [chat controls](chat-controls.store.ts) handle disclosure, attachments
and usage. The [close review](close-review.store.ts) keeps a
[pending command](close-review.types.ts) for the selected conversation.

## How it connects

The [message controls](../../../src/app/features/conversations/elements/README.md)
and the [workspace](../../../src/app/features/conversations/workspace/README.md)
present each choice. The store checks Server’s response.

## How to run or test it

Run the [close checks](close-review.store.spec.ts) with the message control tests.
