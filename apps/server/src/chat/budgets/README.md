# Budget stops in chat

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Chat](../README.md) › Budget stops in chat

**Explaining a spending stop**

Turn reaches a spending limit → **Stop work and explain why** → Member sees what is ending

An assistant that suddenly stops can leave people wondering what happened. When a spending
limit is the cause, this part shows the reason and which pieces of the turn are still
ending.

## What it is responsible for

Protect the member's spending details when someone else reads the chat.
Send the saved stop to the computer before it accepts more work.

## Main files

[The status route](budget-stops.ts) checks membership after loading the
turn and its spending record. [The bridge](bridge-budget-stops.ts) sends
a stop for each affected turn.

## How it connects

The website reads this status for the member, while the chat connection sends the stop to
the computer.

[Budget stops](../../../../../libs/budgets/stops/README.md) selects the recorded limits
and spending evidence. [Budget messages](../../../../../libs/protocol/models/budgets/README.md)
describe the fields the browser may receive. The [chat contract](../README.robot.md#spending-stops-on-the-computer-connection)
shows when to send a stop.

### Business logic

```mermaid
flowchart TD
  decision{"Has a spending stop been saved?"} -->|Yes| yesPath["Send the stop first"]
  decision -->|No| noPath["Continue with the usual checks"]
```

- The saved stop reaches the computer before it can accept more work.
- Membership is checked after the spending record loads.
- A member's spending details stay protected when someone else reads the chat.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/stops/budget-stop-status.test.ts
```
