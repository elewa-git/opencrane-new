# Spending cursor tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Spending reports](../../README.md) › [Spending report cursors](../README.md) › Spending cursor tests

**Reviewing model spending**

Save a report position → **Try valid and altered places** → Confirm resume or restart

A reader should be able to resume the right spending report and should be turned back when
the saved place is damaged or belongs elsewhere. These tests try both situations for calls,
recorded changes and current charges. A failure could mean that a valid report cannot
continue, a wrong position is accepted, or Server receives the wrong restart error.

## What it is responsible for

Check that readers can resume the right report and reject an invalid position.

## Main files

[Spending positions](spending-position.test.ts) covers each report's filters,
the first stored position, malformed JSON and invalid field values.
Saved examples also check the exact text issued for each page, which reports
accept padding and which restart error reaches Server.

## How it connects

The tests call the cursor readers in memory, while separate Server tests cover access checks
and database rebuilds.

The tests call the [cursor readers](../src/README.md) in memory.
The [Server tests](../../pages/README.robot.md#verification)
exercise access checks and database rebuilds separately.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/spending/cursors/test` from the
repository root with the workspace dependencies installed.
