# Shared field checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Common event fields](../README.md) › Shared field checks

**Recording changes in OpenCrane**

Receive a field value → **Apply the shared check** → Use it in an event

Two parts of OpenCrane could disagree about an amount if each had its own idea of a cent.
These source files hold one set of checks for money, identifiers, digests, reason codes and
text. They also give the budget editor and its requests the same choices of payer.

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

### Business logic

- Record identifiers may use only a restricted alphabet.
- Text that PostgreSQL cannot store as JSON data is refused, and team and assistant names
  cannot contain a NUL character.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/fields/test tests/events/registry/test/money.test.ts` at the root.
