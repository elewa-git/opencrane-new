# Budget checks

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › Budget checks

**Checking spending controls**

Set a spending limit → **Test a paid turn** → Confirm the stop and notice

Each paid assistant turn needs the right payer and must respect the saved spending limit.
These tests follow a turn from permission to start through to a possible stop. A failure
could mean the wrong payer is charged, work continues past a stop or participants miss the
notice.

## What it is responsible for

Check the payer, saved limit, renewal decision and the notification that reaches
participants.

## Main files

- [Spending limits, receipts and unsettled calls](administration/README.md)
- [Budget admission and renewal](admission/README.md)
- [Stopping paid work](stops/README.md)
- [Spending reports and settled charges](spending/README.md)

## How it connects

Contributors run them when changing how chat applies a saved spending decision.

[Chat budget handling](../../src/chat/budgets/README.md) connects the saved spending
decision to the active chat.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets
```
