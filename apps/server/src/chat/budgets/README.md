# Budget stops in chat

Show why an assistant stopped and which parts of the turn are still ending.

## What it is responsible for

Protect the member's spending details when someone else reads the chat.
Send the saved stop to the computer before it accepts more work.

## Main files

[The status route](budget-stops.ts) checks membership after loading the
turn and its spending record. [The bridge](bridge-budget-stops.ts) sends
a stop for each affected turn.

## How it connects

[Budget stops](../../../../../libs/budgets/stops/README.md) selects the recorded limits
and spending evidence. [Budget messages](../../../../../libs/protocol/models/budgets/README.md)
describe the fields the browser may receive. The [chat contract](../README.robot.md#spending-stops-on-the-computer-connection)
shows when to send a stop.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/stops/budget-stop-status.test.ts
```
