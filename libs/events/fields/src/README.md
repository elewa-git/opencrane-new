# Shared field checks

Event writers and readers need to agree on what counts as one cent or a digest.

## What it is responsible for

Check amounts, identifiers, digests and reason codes in memory.

## Main files

[fields.ts](fields.ts) defines the four schemas and their rejection messages.

## How it connects

[Event definitions](../../main/src/data.ts) compose the checks with their own fields.
The [package guide](../README.md) explains how to use them.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/main/test/money.test.ts` at the root.
