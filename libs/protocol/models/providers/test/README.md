# Provider refusal examples

A test can require a price even when a model choice does not.

## What it is responsible for

Keep model choice and paid test refusals distinct. Reject malformed reasons.

## Main files

[Provider refusal tests](provider-refusal.test.ts) cover known and unfamiliar replies.

## How it connects

The [reply checks](../src/refusals.ts) run in memory without a provider connection.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/providers/test` at the root.
