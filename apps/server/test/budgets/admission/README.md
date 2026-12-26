# Budget admission and renewal

Check how a paid turn gets permission to start or continue.

## What it is responsible for

Check payer selection, queued starts and the recorded decision when admission races with a
change to a limit.

## Main files

- [budget-admission-races.test.ts](budget-admission-races.test.ts)
- [budget-choices.test.ts](budget-choices.test.ts)
- [budget-renewal.test.ts](budget-renewal.test.ts)
- [decision-index-integrity.test.ts](decision-index-integrity.test.ts)
- [decision-measurement.test.ts](decision-measurement.test.ts)

## How it connects

[Chat budget handling](../../../src/chat/budgets/README.md) connects the saved spending
decision to the active chat.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/admission
```
