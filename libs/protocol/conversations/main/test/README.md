# Conversation row examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Conversation messages](../../README.md) › [Chat list checks](../README.md) › Conversation row examples

**Opening recent conversations**

Prepare rows in earlier and current forms → **Check the example rows** → Show any row that is misread

People expect their old conversations to open after an upgrade. These examples check valid,
incomplete and mixed rows across all three modes, both kinds of assistant and every saved
status. A failure could mean that a saved conversation is unreadable or that a confused row
is accepted.

## What it is responsible for

Check all three modes, both kinds of assistant and each saved status.

## Main files

[rows.test.ts](rows.test.ts) supplies valid, incomplete and mixed rows.
[Composer examples](session-defaults.test.ts) check personal and shared defaults
and reject unexpected permission fields.

## How it connects

Maintainers use the results to see whether a change to the row check or the composer
defaults breaks personal or shared assistant sessions, or lets unexpected permission fields
through.

The tests pass independent wire examples to [the row check](../src/rows.ts).
See the [package guide](../README.md) for the callers.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/conversations/main/test` from the repository root.
