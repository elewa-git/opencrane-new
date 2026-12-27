# Operator setting examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [OAuth checks for tool accounts](../README.md) › Operator setting examples

**Testing tool sign-in settings**

Write sample operator settings → **Check limits and reserved names** → Confirm valid settings stay readable

Operators provide public settings before members can sign in to a tool account. These tests
try different lengths, characters, permission limits and reserved names. A failure could
mean that saved settings become unreadable or that invalid ones are accepted. Recognising a
settings name never grants permission to use the operation it describes.

## What it is responsible for

Keep saved OAuth settings readable when the event and configuration checks share rules.
A recognised settings key never grants permission to call that operation.

## Main files

[Configuration tests](configuration.test.ts) exercise digest length, permitted characters,
scope limits and reserved names.

## How it connects

Maintainers use these independent examples to check the settings rules shared with the
account worker, without needing a service or credential.

Use [OAuth settings](../README.md) and the
[tool request validator](../../../../protocol/tools/requests/README.md)
with independent examples. These tests require no service or credential.

<details>
<summary>Technical details</summary>

Check the public settings used by the [account worker](../../../accounts/README.md).

</details>

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/oauth/test`
from the repository root.
