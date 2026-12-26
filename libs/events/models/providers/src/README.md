# Provider event checks

A saved connection and its verification attempts share the same provider ID and revision.

## What it is responsible for

Check provider records before use. The caller checks current permissions and available funds.

## Main files

[Choices](choices.ts) names the saved settings, verification results and event types.
[Turn binding](turn-binding.ts) names the chat task and checks the provider ID
with the saved position that selected it.
[Model IDs](ids.ts) accepts the dots in model names that ordinary record IDs exclude.
[Providers](providers.ts) defines the settings, verification, retirement and managed call records.

## How it connects

The [registry](../../../main/src/registry.ts) uses these definitions for replay.
The package shares [record identifiers](../../../fields/src/ids.ts)
and [secret references](../../../connections/main/src/secret-reference.ts)
with the other connection checks.

## How to run or test it

Run `nice -n 10 npx vitest run tests/events/registry/test/generated-examples.test.ts` at the root.
