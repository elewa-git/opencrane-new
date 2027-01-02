# Spending limit replies

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Budgets](../../README.md) › [Spending limit replies](../README.md) › Tests

**Managing spending limits**

Build a sample reply → **Compare it with the request** → Check the result

These tests check that Server recognises the right saved limit when a gateway reply arrives.
A failure could mean an administrator is shown another member's change, a mismatched stop or
an incomplete refusal as a valid answer.

## What it is responsible for

Keep the original receipt separate from current spending. Reject another
member’s change, a mismatched stop or an incomplete refusal.

## Main files

[Command replies](command-reply.test.ts) cover saved changes, retries,
revision conflicts and lost access.

## How it connects

The examples exercise [the reply check](../src/command-reply.ts) in memory.
They need no active gateway, budget process or event store.

## How to run or test it

Run `nice -n 10 npx vitest run libs/budgets/commands/test` at the repository root.
