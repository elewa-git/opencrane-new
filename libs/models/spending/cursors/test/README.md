# Spending cursor tests

Exercise the page rules for calls, recorded changes and current charges.

## What it is responsible for

Check that readers can resume the right report and reject an invalid position.

## Main files

[Spending positions](spending-position.test.ts) covers each report's filters,
the first stored position, malformed JSON and invalid field values.
Saved examples also check the exact text issued for each page, which reports
accept padding and which restart error reaches Server.

## How it connects

The tests call the [cursor readers](../src/README.md) in memory.
The [Server tests](../../../main/README.robot.md#spending-page-continuations)
exercise access checks and database rebuilds separately.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/spending/cursors/test` from the
repository root with the workspace dependencies installed.
