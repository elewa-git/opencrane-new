# Stopping paid work

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Budget checks](../README.md) › Stopping paid work

**Checking spending controls**

Reach a spending limit → **Test the stop** → Check notices and charges

When a payer reaches a spending limit, the stop has to reach both the member and the
Computer. These tests check delivery during another call, a queued upload or a reconnect. A
failure could let paid work continue, stop the wrong payer, repeat a notice or record an
incorrect charge.

## What it is responsible for

Check how a saved stop reaches a member and the Computer even when another call holds the
chat open.

## Main files

- [Delivering the stop](bridge-budget-stop.test.ts) checks that a stop arrives before a
  queued upload, survives a reconnect and affects only the payer who reached the limit.
- [Restart after refusal](budget-refusal-restart.test.ts) checks that a failed decision
  write leads to one notice and no charge when the Computer reconnects.
- [budget-stop-socket.test.ts](budget-stop-socket.test.ts)
- [Spending details](budget-stop-status.test.ts) checks call order, charges and who can read them.
- [bridge-budget-watcher.test.ts](bridge-budget-watcher.test.ts)

## How it connects

Contributors run them when changing how chat delivers saved spending stops, using
independent examples of the expected replies.

[Chat budget handling](../../../src/chat/budgets/README.md) connects the saved spending
decision to the active chat. [Budget stops](../../../../../libs/budgets/stops/README.md) reads
the saved charges. The tests use independent examples of the expected replies.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/stops
```
