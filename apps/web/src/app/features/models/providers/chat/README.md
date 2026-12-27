# Use a provider for member chats

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Models in the website](../../README.md) › [Models and providers](../README.md) › Use a provider for member chats

**Setting up AI models**

Save a provider connection → **Choose the default chat model** → Members start chatting

Members need a working model before an assistant can answer them. Here an owner or admin
picks the default chat model, or pauses new calls on one provider.

## What it is responsible for

Show the current chat setup and offer only available actions. A saved connection still needs
an enabled model and permission to use it.

## Main files

The [chat controls](provider-chat.component.ts) pass the current provider and selected model
from the [form](provider-chat.component.html).

## How it connects

The provider form supplies the current provider and selected model. The chat store checks
the latest default before a change is made.

The [chat store](../../../../../../state/models/providers/chat/README.md) checks the latest
default and follows the original command after a missing reply.

### Business logic

- Only actions available at that moment are offered.
- If the reply to a settings change is lost, the original request is checked for its result.

## How to run or test it

Run the [chat tests](provider-chat.component.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
