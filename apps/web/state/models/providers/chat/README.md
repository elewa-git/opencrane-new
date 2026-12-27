# Provider for member chats

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Model use in the browser](../../README.md) › [Which models a connection enables](../README.md) › Provider for member chats

**Setting up AI models**

Connect a provider → **Choose the chat default** → Start or pause new calls

Members' chats need a default model, and one provider connection has to supply it. An
administrator can change that choice or pause new calls. The website also shows when an
earlier change is still waiting for an answer.

## What it is responsible for

Keep the current binding and provider revisions with each command. Check an unresolved
operation before offering another switch.

## Main files

The [chat store](provider-chat.store.ts) uses [chat choices](provider-chat.types.ts) to
distinguish changing the default from pausing new calls.

## How it connects

The provider controls show the choices and send the selected change for that connection.

The [provider
controls](../../../../src/app/features/models/providers/chat/provider-chat.component.ts) show
these choices. The [request functions](../requests/README.md) submit the command for the
selected provider.

### Business logic

```mermaid
flowchart TD
  decision{"Is an earlier change unresolved?"} -->|Yes| yesPath["Check its result"]
  decision -->|No| noPath["Offer the switch"]
```

- Changing the default is a separate choice from pausing new calls.
- Every change carries the current versions of the chat setting and the provider.
- An unresolved change must be checked before another switch is offered.

## How to run or test it

Run the [chat
tests](../../../../src/app/features/models/providers/chat/provider-chat.component.spec.ts) with
the [provider suite](../README.md#how-to-run-or-test-it).
