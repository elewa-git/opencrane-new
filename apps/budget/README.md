# Budget

[OpenCrane](../../README.md) › [Applications](../README.md) › Budget

**Keeping an accurate spending record**

Become the only active writer → **Rebuild totals from saved events** → Accept work and record spending

## What this is

OpenCrane needs to know what earlier calls have cost before assistants can spend more.
Budget puts one writer in charge of the spending record. That writer rebuilds the totals
from saved events before the gateway can accept work.

## Where it fits

```mermaid
flowchart LR
  process["apps/server<br/>private services"] -->|requests leadership| budget["apps/budget<br/>single writer"]
  gateway["Agent Gateway in tests"] -->|Limit change or usage on separate ports| budget
  budget -->|Check current access| permissions["OpenFGA"]
  worker["Ops dispatcher"] -->|saved event references| budget
  budget -->|holds the lease| db["PostgreSQL<br/>session lock"]
  budget -.-> actor["libs/models<br/>budget rules"]
  actor -->|replays spending and saves changes| events["NATS JetStream<br/>silo event log"]
  budget -->|supplies the writer and usage check| process
```

### Business logic

```mermaid
flowchart TD
  decision{"Were the spending totals rebuilt?"} -->|Yes| yesPath["Let the private services start"]
  decision -->|No| noPath["Keep the private services closed"]
```

- Each silo has only one active budget writer at a time.
- The writer works out each charge from saved records, so a caller cannot choose the amount.
- If the writer loses its original database connection, it must stop and the next writer
  must rebuild the totals before taking over.

<details>
<summary>Technical details</summary>

The [private launcher](../../infra/dev-stack/private-services.ts) supplies
this application to the [models process](../server/src/models-main.ts).
Budget uses the process's PostgreSQL connection pool to hold a lease, an
exclusive right to run this silo's writer. Budget uses
[Budget replay](../../libs/budgets/replay/README.md) to rebuild
spending from events in NATS JetStream. The current installation
runs these apps together while they share the same writer.

The [private listener](src/settlement.ts) accepts references to saved events.
Only the writer can determine a charge. A caller cannot supply an amount.
In [isolated tests](test/settlement/README.md) the dispatcher and listener use
separate certificates. The writer checks its database lease before settlement.
In tests a [separate listener](src/commands.ts) accepts an administrator’s
signed change to a spending limit from Agent Gateway. Tests can run that
listener in a [standalone process](src/command-main.ts) with its own
disposable event log, database and permission service. The broker limits
its writes to the budget stream for that silo. That process handles
limit changes only. A separate test gives the listener a private Service
name and checks that a Gateway for another installation cannot send it a
change. Installed gateways still use their existing writer.

</details>

## What it is responsible for

- Acquire a lease for this silo before starting its writer.
- Supply the installation's default paying group when the writer starts.
- Check each saved effect or Computer loss before changing what a call costs.
- Check the signed command, current administrator access and the original
  writer session before changing a limit. On the private test connection,
  also check the Gateway certificate.
- Read local Gateway reports before changing month or expiring reservations.
  Stop if the writer loses its original database session.
- Test a [separate connection for usage](src/usage/README.md) that accepts
  counts and failures. The writer uses the price saved with the permit.
  The test checks overdue calls only after the Gateway finishes reporting.
- Keep the lease until the private services have shut down.

## Processes it handles

1. On startup, a process waits for the previous writer to leave. Budget starts a
   writer on the saved history and gives the running services the same locked
   connection so they can check that they still hold the lease.
2. If replay fails, the services stay closed. When a running service stops,
   Budget waits for shutdown before giving another process a turn.
3. If the standalone writer loses its database connection, it closes its
   listener. The next process must take the lease and replay spending
   before it can confirm an earlier change.

## How to run or test it

Use the local NATS test binary and Docker for PostgreSQL and OpenFGA.
Run these from the repository root.

```sh
nice -n 10 npm run typecheck -w apps/budget
nice -n 10 npx vitest run apps/budget/test
```

## Folders

- [Startup](src/README.md) connects the lease to the writer.
- [Tests](test/README.md) cover replay, lost replies and shutdown.

## Where to read more

[Startup settings](README.robot.md) lists the defaults and callback contract.
See [why events hold the budget](../../docs/adr/0001-event-store-nats-jetstream.md)
and the [planned deployment](../../ARCHITECTURE.md#application-responsibilities).
