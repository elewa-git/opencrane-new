# Budget writer

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Budget writer

**Saving spending decisions**

Try to save decision → **Check any missing reply** → Return confirmed event

## What this is

The event log may save a spending change even when its reply never arrives. The budget
writer looks for the original command in later records, so the budget actor knows whether
money is on hold before it approves another call or releases that money. The package also
checks references to saved charge reports sent by the Ops worker.

## Where it fits

```mermaid
flowchart LR
  service["Budget service"] -->|starts| actor["Budget actor"]
  worker["Ops worker"] -.->|send saved event references| writer
  writer -.->|check peers in tests| commands["Budget certificates"]
  actor -->|save a decision| writer["Budget writer"]
  writer -->|conditional append| store["Event store"]
  store -->|publish| log["NATS JetStream"]
  writer -->|confirmed record| actor
  actor -->|apply change| replay["Budget replay"]
```

### Business logic

- After an interrupted write, the writer keeps the original command and its place in the
  event log, then settles the outcome before allowing another spending change.
- The writer checks access again when it retries after a conflict.
- The Ops worker sends only references to saved events, and the budget actor reads the
  amounts from the event log.
- Certificate checks between the dispatcher and Budget are shown only in isolated tests, not
  as part of the deployed settlement service.

<details>
<summary>Technical details</summary>

Check whether a spending change was saved when the event log did not reply.

A caller must know whether a hold exists before it can approve another
call or release that money.

[Budget](../../../apps/budget/README.md) acquires the lease for one silo.
The [budget actor](../actor/src/actor.ts) queues commands
and decides how much to hold or settle. It uses this package to save each
decision through the [event store](../../event-store/main/README.md).



[Budget operations](src/budget-writer.types.ts) supply the event name
and fields. The event catalogue checks the fields before a write.

The [Ops worker](../../../apps/ops/src/worker.ts) uses the
[settlement handler](src/settlement-handler.ts) when a saved report changes a charge.
It sends references only. The actor reads the amount from the event log.
In isolated tests, [Budget certificates](../commands/README.md) let the
dispatcher and Budget check each other's identity before sharing a reference.

The [receiver](src/settlement.ts) checks those references. It records a refusal
if the event is invalid or the writer cannot apply it.

</details>

## What it is responsible for

Preserve the original command and stream position across an interrupted
write. Recheck access when retrying a conflict. Return confirmed events
to the actor so it can [rebuild balances](../replay/README.md).

## Processes it handles

A missing acknowledgement can mean that the event was saved. The writer
checks later records for the original command before allowing another
spending change. If another writer took over, the old writer stops.

## How to run or test it

From the repository root, run the compiler and the tests that exercise the
writer through the actor. The recovery cases use a local NATS test server.

```sh
nice -n 10 npm run typecheck -w @opencrane/budgets-writer
nice -n 10 npx vitest run tests/integration/models/usage/test/access-clock.test.ts tests/integration/models/recovery/test/budget-recovery.test.ts
```

The actor supplies the silo's store, the record handler and the current
deadline. Recover pending writes before admitting further work.

```ts
import { BudgetWriter } from '@opencrane/budgets-writer';

const writer = new BudgetWriter(store, silo, applyRecord);
await writer.recover(deadline);
```

## Where to read more

See the [source guide](src/README.md), [recovery rules](README.robot.md)
and [budget responsibilities](../README.md).
