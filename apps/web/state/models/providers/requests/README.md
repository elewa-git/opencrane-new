# Provider requests

Check the provider list, available models and the result of each setup command.

## What it is responsible for

Read the original command after a lost reply. A refused request and a missing price need
different responses. Neither should cause the browser to repeat a paid test.

## Main files

The [request functions](provider-api.ts) check each reply. The
[results](provider-api.types.ts), [commands](provider-command.types.ts) and [saved
rows](provider.types.ts) describe what each operation needs.

## How it connects

[Provider settings](../../../../../../libs/protocol/models/providers/src/settings.ts)
name the commands and connection states. The key form submits a key to Server.
Only Server can supply a stored reference.
[Verification commands](../../../../../../libs/protocol/models/verification/src/command.types.ts)
keep a paid model check distinct from a free connection check.
[Shared grants](../../../access/README.md) describe recipients and existing permissions.

The [provider page](../provider-page.store.ts) and [chat store](../chat/provider-chat.store.ts)
supply the active connection and request. Protocol defines the replies.

## How to run or test it

Run the [request tests](provider-api.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
