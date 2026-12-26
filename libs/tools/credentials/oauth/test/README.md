# Operator setting examples

Check the public settings used by the [account worker](../../../accounts/README.md).

## What it is responsible for

Keep saved OAuth settings readable when the event and configuration checks share rules.
A recognised settings key never grants permission to call that operation.

## Main files

[Configuration tests](configuration.test.ts) exercise digest length, permitted characters,
scope limits and reserved names.

## How it connects

Use [OAuth settings](../README.md) and the
[tool request validator](../../../../protocol/tools/requests/README.md)
with independent examples. These tests require no service or credential.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/oauth/test`
from the repository root.
