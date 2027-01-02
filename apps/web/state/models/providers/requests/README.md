# Provider requests

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Model use in the browser](../../README.md) › [Which models a connection enables](../README.md) › Provider requests

**Setting up AI models**

Submit a setup change → **Check the reply** → Show the next action

An administrator who saves a key or tests a model needs a reliable answer. This part of the
website sends each setup request and checks what comes back. After a lost reply, it looks up
the original request so a paid test is not run twice.

## What it is responsible for

Read the original command after a lost reply. A refused request and a missing price need
different responses. Neither should cause the browser to repeat a paid test.

## Main files

The [request functions](provider-api.ts) check each reply. The
[results](provider-api.types.ts), [commands](provider-command.types.ts) and [saved
rows](provider.types.ts) describe what each operation needs.

## How it connects

The provider page and chat settings supply the connection and request, then use the checked
reply to update the screen.

[Provider settings](../../../../../../libs/protocol/models/providers/src/settings.ts)
name the commands and connection states. The key form submits a key to Server.
Only Server can supply a stored reference.
[Verification commands](../../../../../../libs/protocol/models/verification/src/command.types.ts)
keep a paid model check distinct from a free connection check.
[Shared grants](../../../access/README.md) describe recipients and existing permissions.

The [provider page](../provider-page.store.ts) and [chat store](../chat/provider-chat.store.ts)
supply the active connection and request. Protocol defines the replies.

### Business logic

- A refused request and a missing price lead to different responses, and neither repeats a
  paid test.
- A paid model test is kept separate from a free connection check.
- Only Server can supply the stored reference for a key.

## How to run or test it

Run the [request tests](provider-api.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
