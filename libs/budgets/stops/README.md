# Turn spending stops

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Turn spending stops

**Checking turn spending stops**

Read saved spending events → **Find the first stop** → Return stop to caller

## What this is

A turn is one reply to a message, and a spending limit can stop it while calls are still
running. This package reads the event log to check the turn's allowance and explain any
saved stop. Server can then see which calls may have gone out and which charges are final.

## Where it fits

Within [Budgets](../README.md), the stop reader runs in the caller's process.
It reads the event log through [Event Store](../../event-store/main/README.md).
The [writer](../../../apps/budget/README.md) records changes to spending.
Server checks who may see the result and sends stops to the computer.

```mermaid
flowchart LR
  server["Server"] -.-> stops["Turn spending stops"]
  conversations["Conversations"] -.-> stops
  models["Models"] -.-> stops
  stops -.-> replay["Budget replay"]
  stops -.-> store["Event Store"]
  stops -.-> turns["Turn events"]
  stops -.-> contract["Budget status"]
```

### Business logic

- Models checks the caller, computer and payer before accepting delegated work, which must
  also belong to the original run and still be able to use its allowance.
- Conversations checks for spending stops when renewing access, and the Server bridge sends
  a stop to the computer before more work.
- A status lookup still finds the saved stop after another spending limit changes.

<details>
<summary>Technical details</summary>

Check a turn’s spending allowance and explain a saved stop.

A turn is one reply to a message. A spending limit can stop that reply
while the assistant still has calls in progress. The reader tells Server
which calls may have gone out and which charges are final.

</details>

## What it is responsible for

- Check that delegated work belongs to the original run and can still use its allowance.
- Select the first spending stop for each unfinished turn.
- Explain a stop using reasons that apply to the turn and list its calls in the saved order.

## Processes it handles

[Conversations](../../conversations/admission/main/src/admission.ts) checks for
spending stops when renewing access. [Models](../../models/decisions/native-delegation/src/descendant-admission.ts)
checks the caller, computer and payer before accepting delegated work.
The [bridge](../../../apps/server/src/chat/budgets/bridge-budget-stops.ts)
sends the stop before more work. The [status route](../../../apps/server/src/chat/budgets/budget-stops.ts)
looks up the saved stop even if another limit has since changed.

## How to run or test it

Run from the repository root with the disposable test services available.

```sh
nice -n 10 npm run typecheck -w @opencrane/budgets-stops
nice -n 10 npx vitest run apps/server/test/budgets/stops
```

Use the rows already loaded by the bridge and its set of closed turns.

```ts
import { pendingBudgetStops } from '@opencrane/budgets-stops/pending';

const waiting = pendingBudgetStops(rows, closed);
```

## Where to read more

See the [source guide](src/README.md), [contracts](README.robot.md),
[Budget replay](../replay/README.md) and [Server tests](../../../apps/server/test/budgets/stops/README.md).
