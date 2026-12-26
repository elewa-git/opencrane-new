# Provider verification replies

Read a signed check’s result without calling the provider again.

## What it is responsible for

Check the saved provider, revision and operation before passing a receipt to settings.

## Main files

[verification.ts](verification.ts) covers saved checks, refusals and unrecognised replies.

## How it connects

[The package](../README.md) uses [provider replies](../../providers/README.md)
and [the signed request contract](../../verification/README.md) in memory.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/provider-checks/test` at the root.
