# Use a provider for member chats

Choose a default chat model or pause new calls on one provider.

## What it is responsible for

Show the current chat setup and offer only available actions. A saved connection still needs
an enabled model and permission to use it.

## Main files

The [chat controls](provider-chat.component.ts) pass the current provider and selected model
from the [form](provider-chat.component.html).

## How it connects

The [chat store](../../../../../../state/models/providers/chat/README.md) checks the latest
default and follows the original command after a missing reply.

## How to run or test it

Run the [chat tests](provider-chat.component.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
