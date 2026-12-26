# Budget replay examples

Check the effects of individual saved fields before a writer or database
depends on them.

## What it is responsible for

Keep earlier records readable and reject incomplete calls. Check the
sequence, payer and largest charge that survive replay.

## Main files

[budget-replay-fields.test.ts](budget-replay-fields.test.ts) applies saved
holds, charges and spending limits to an empty budget.

## How it connects

These tests use [replay](../src/README.md) and the [saved tariff](../../../models/pricing/README.md).
They require no live provider.

## How to run or test it

Run `nice -n 10 npx vitest run libs/budgets/replay/test` from the repository root.
