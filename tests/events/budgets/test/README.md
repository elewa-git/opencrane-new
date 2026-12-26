# Budget record examples

Use these tests to compare the public event registry against the turn and budget contracts.

## What it is responsible for

Keep the provider choice consistent across records and distinguish an unresolved cost
from a call that never left the silo.

## Main files

- [Turn validation](provider-turn-validation.test.ts) checks saved choices and invalid identifiers.
- [Budget receipts](budget-receipts.test.ts) checks schema identity and settlement outcomes.

## How it connects

The [registry lookup](../../../../libs/events/main/src/event-lookup.ts) reads the
same contract definitions used by the budget writer.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/budgets/test`.
The [suite guide](../README.md) gives the type check.
