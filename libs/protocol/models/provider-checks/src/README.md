# Provider verification replies

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Provider check receipts](../README.md) › Provider verification replies

**Connecting a model provider**

Receive the signed check's reply → **Match provider, revision and operation** → Pass the receipt to settings

After a provider test, Server needs to know which connection the reply describes. This
folder reads the result already received, so the provider is not called again. It recognises
saved checks, refusals and replies it cannot confirm.

## What it is responsible for

Check the saved provider, revision and operation before passing a receipt to settings.

## Main files

[verification.ts](verification.ts) covers saved checks, refusals and unrecognised replies.

## How it connects

Server uses the matched receipt to report the test on the provider settings page.

[The package](../README.md) uses [provider replies](../../providers/README.md)
and [the signed request contract](../../verification/README.md) in memory.

### Business logic

- The provider, revision and operation must match before a receipt reaches settings.
- Refusals and unrecognised replies remain separate from saved checks.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/provider-checks/test` at the root.
