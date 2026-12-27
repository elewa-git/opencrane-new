# Budget admission and renewal

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Budget checks](../README.md) › Budget admission and renewal

**Checking spending controls**

Choose who pays → **Test the start or renewal** → Continue the paid turn

A paid turn may ask to start at the same moment someone changes the spending limit. These
tests check who pays, how queued turns start and which decision is recorded. A failure could
let work start or continue without the right approval, or block a turn that should proceed.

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

Contributors run them when changing how chat connects a saved spending decision to an active
turn.

[Chat budget handling](../../../src/chat/budgets/README.md) connects the saved spending
decision to the active chat.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/admission
```
