# Provider reply examples

A test can require a price even when a model choice does not.

## What it is responsible for

Check saved choices, progress fields and refusal reasons. Keep a missing price
separate from a refusal to choose a model.

## Main files

[Provider reply tests](provider-replies.test.ts) cover services, model choices,
receipts and known and unfamiliar refusals.

[Verification cases](verification.test.ts) reject another connection’s receipt
and check that private details stay on the gateway.

## How it connects

The [reply checks](../src/README.md) run in memory without a provider connection.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/providers/test` at the root.
