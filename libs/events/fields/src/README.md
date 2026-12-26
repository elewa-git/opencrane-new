# Shared field checks

Event writers and readers need to agree on what counts as one cent or a digest.

## What it is responsible for

Check amounts, identifiers, digests, reason codes and text in memory.

## Main files

[Budget fields](budget.types.ts) names each change in the budget log and gives
Web and Protocol the same payer choices.
[fields.ts](fields.ts) checks money, identifiers, request references, digests and reason codes.
[ids.ts](ids.ts) checks the restricted alphabet for record identifiers.
[storage-safe-text.ts](storage-safe-text.ts) rejects characters PostgreSQL cannot store in JSONB.

## How it connects

The shared `hasNoNul` check also protects team and assistant names during replay.

[Event definitions](../../main/src/data.ts) compose the checks with their own fields.
The [package guide](../README.md) explains how to use them.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/fields/test tests/events/registry/test/money.test.ts` at the root.
