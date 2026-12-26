# Spending limit replies

Check how Server recognises a saved limit when a gateway reply arrives.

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
