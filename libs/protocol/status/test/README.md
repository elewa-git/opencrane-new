# Shared status examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Shared status messages](../README.md) › Shared status examples

**Checking an integration**

Prepare sample replies → **Test each status name** → Refuse unexpected names

Services and browser screens each have their own notices, and mixing them could mislead
someone about a saved result. These tests try every shared status, a missing status and a
notice that belongs only to the browser. A failure would mean a valid service reply could be
refused, or an unexpected one accepted.

## What it is responsible for

Exercise each wire value, a missing status and an unexpected local notice.

## Main files

[Status tests](shared-state.test.ts) compare the allowed names with independent replies.

## How it connects

Developers run these examples locally after changing the status check, with no browser or
database needed.

The [validator](../src/shared-state.ts) runs locally. No browser or database is needed.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/status/test` at the root.
