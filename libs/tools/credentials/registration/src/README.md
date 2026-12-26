# Check a saved tool registration

Identify the reviewed installation and the account check an administrator approved.

## What it is responsible for

Check the supplied records without starting a request or retrieving a credential.

## Main files

- [Server checks](server.ts) compare the connection, account mode and latest catalogue.
- [Refusals](refusal.ts) identify an unavailable check without returning private details.
- [Identity checks](identity.ts) find the reviewed tool and bind the verified account to it.

## How it connects

Use the [tool policy](../../../review/src/choices.ts) to check publication.
[Personal keys](../../personal/README.md) asks Gateway to verify the account.
[Tool accounts](../../../accounts/README.md) checks the address used for sign-in.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it). They do not use live credentials.
