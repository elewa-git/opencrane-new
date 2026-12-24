# Conversation row examples

Saved conversation rows need to remain readable across upgrades.

## What it is responsible for

Check all three modes, both kinds of assistant and each saved status.

## Main files

[rows.test.ts](rows.test.ts) supplies valid, incomplete and mixed rows.
[Composer examples](session-defaults.test.ts) check personal and shared defaults
and reject unexpected permission fields.

## How it connects

The tests pass independent wire examples to [the row check](../src/rows.ts).
See the [package guide](../README.md) for the callers.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/conversations/main/test` from the repository root.
