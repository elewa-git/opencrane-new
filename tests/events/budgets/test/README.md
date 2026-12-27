# Budget record examples

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Event registry tests](../../README.md) › [Budget registry tests](../README.md) › Budget record examples

**Paying for a model call**

Save the provider choice → **Test the turn and its receipt** → Read the recorded outcome

When an assistant uses a paid model, OpenCrane saves the provider choice and a receipt for
the outcome. These examples check that the records agree. A failure could mean that an
invalid choice was accepted, or that an unresolved cost was confused with a call that was
never sent.

## What it is responsible for

Keep the provider choice consistent across records and distinguish an unresolved cost
from a call that never left the silo.

## Main files

- [Turn validation](provider-turn-validation.test.ts) checks saved choices and invalid identifiers.
- [Budget receipts](budget-receipts.test.ts) checks schema identity and settlement outcomes.

## How it connects

The tests read budget definitions through the event registry, using the same contracts as
the budget writer.

The [registry lookup](../../../../libs/events/main/src/event-lookup.ts) reads the
same contract definitions used by the budget writer.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/budgets/test`.
The [suite guide](../README.md) gives the type check.
