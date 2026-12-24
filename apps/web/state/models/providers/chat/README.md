# Provider for member chats

Track which connection supplies the default model and whether new calls can start.

## What it is responsible for

Keep the current binding and provider revisions with each command. Check an unresolved
operation before offering another switch.

## Main files

The [chat store](provider-chat.store.ts) uses [chat choices](provider-chat.types.ts) to
distinguish changing the default from pausing new calls.

## How it connects

The [provider
controls](../../../../src/app/features/models/providers/chat/provider-chat.component.ts) show
these choices. The [request functions](../requests/README.md) submit the command for the
selected provider.

## How to run or test it

Run the [chat
tests](../../../../src/app/features/models/providers/chat/provider-chat.component.spec.ts) with
the [provider suite](../README.md#how-to-run-or-test-it).
