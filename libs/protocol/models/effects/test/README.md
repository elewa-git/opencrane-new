# Call review examples

Check the data a reviewer sees before and after saving a decision.

## What it is responsible for

Keep examples independent of the production choices so a change to a saved
value breaks a test. Reject extra receipt details and unsafe cent amounts.

## Main files

[Review examples](effects.test.ts) exercise the four charge states, both kinds
of evidence, older replies without receipts and the status of a conflict.

## How it connects

Vitest supplies example replies directly to the [checks](../src/effects.ts).
The [Server tests](../../../../../apps/server/test/budgets/administration/effects.test.ts) exercise
access and persistence separately.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/effects/test` at the root.
The examples need no database.
