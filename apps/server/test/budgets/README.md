# Budget checks

Follow a paid turn from admission to a possible spending stop.

## What it is responsible for

Check the payer, saved limit, renewal decision and the notification that reaches
participants.

## Main files

- [Spending limits, receipts and unsettled calls](administration/README.md)
- [Budget admission and renewal](admission/README.md)
- [Stopping paid work](stops/README.md)
- [Spending reports and settled charges](spending/README.md)

## How it connects

[Chat budget handling](../../src/chat/budgets/README.md) connects the saved spending
decision to the active chat.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets
```
