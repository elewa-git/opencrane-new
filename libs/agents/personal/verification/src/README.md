# Verifying one personal account

Make the fixed request that asks a reviewed identity tool for its current account.

## What it is responsible for

Build a fresh request with empty arguments. Refuse an invalid tool name or
account identifier. Leave the key and destination with Agent Gateway.

## Main files

- [Request](check.ts) checks the name, invokes the callback once and checks the subject.
- [Types](check.types.ts) describe the request and the only operation the agent can use.

## How it connects

The [tool name rules](../../../../protocol/tools/requests/src/name.ts) also apply
during discovery. The [account contract](../../../../events/connections/main/src/accounts.ts)
defines a valid subject. Gateway supplies the operation after checking access.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) from the root.
