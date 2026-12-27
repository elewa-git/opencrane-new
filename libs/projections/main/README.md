# libs/projections/main

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Projections

**Showing saved activity**

A worker receives a saved change → **The runner updates the table and position** → A screen loads the result

## What this is

Opening a chat or member list would be slow if every past change had to be read first. This
package gives workers a shared runner that applies saved events to tables screens can load
quickly. It also defines the database operations a projection can use and keeps the Routine
read tables. The original event log remains the record of what happened.

## Where it fits

Background workers call the runner to keep tables current. The server reads the tables and
checks access before returning private information.

```mermaid
flowchart LR
  ops["apps/ops<br/>background workers"] -.->|runs updates| projections["libs/projections/main<br/>runner and Routine tables"]
  topics["Topic packages<br/>table definitions"] -.->|supply projections| ops
  models["libs/models<br/>AI access rules"] -.->|checks routines| projections
  projections -.->|records attempts| attempts["Observability<br/>Handler attempts"]
  projections -.->|reads events| store["libs/event-store<br/>saved event log"]
  projections -.->|checks event definitions| events["libs/events<br/>event definitions"]
  projections -->|saves tables and positions| database["libs/projections/database<br/>database adapter"]
  database -->|runs queries| pg["PostgreSQL<br/>content database"]
  pg -->|read tables| server["apps/server<br/>back end"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Did the whole update succeed?"} -->|Yes| yesPath["Save the table and position"]
  decision -->|No| noPath["Leave the event to retry"]
```

- A table change and the worker's position are saved together, so a failed update can be
  tried again.
- Live workers can resume an interrupted read, but a missing event stops them. A manual
  rebuild stops on either problem.
- Rebuilding restores tables without sending messages, changing permissions or starting
  work. Routine readers and workers stay stopped until the entire rebuild has committed.

<details>
<summary>Technical details</summary>

A [read table](../../../GLOSSARY.md#read-table-projection) is a copy arranged so
screens can load data quickly. The [runner](src/runner.ts) receives a projection from
a worker, reads its events in order and saves the table changes with the new position.
The [database interfaces](src/db.ts) define the operations available to that projection.
The [database package](../database/README.md) supplies the PostgreSQL adapter.
The saved event log remains the record of what happened.

This package belongs to the event core in the [Projections domain](../README.md).
[apps/ops](../../../apps/ops/README.md) runs the workers, and
[apps/server](../../../apps/server/README.md) reads the resulting tables.
Callers check access before returning private data.
The runner uses [handler recording](../../observability/handlers/README.md)
to log an attempt and track how long it takes.

One worker can run several projections. The conversations worker runs the
[child request index](../conversations/children/README.md) alongside the
[conversation feed](../conversations/feed/README.md).
The runner keeps a separate position for each.

Import each reader from the module that maintains its table. For example, use
[`@opencrane/projections-people-members`](../people/members/src/members.ts) for membership and
[`@opencrane/projections/runner`](src/runner.ts) to apply changes. A reader can load
its own table without loading unrelated database adapters and rebuild commands.

</details>

## What it is responsible for

- Apply saved events in order and commit each worker's position with its table changes.
- Resume interrupted live reads and stop when an event is missing.
- Define the database operations and lock key shared by projections.
- Build the Routine read tables and list routines in their original event order.
- Tell member and provider reviews whether a silo has any saved routines.
  Check that the table is up to date before reporting that there are none.
- Rebuild the Routine tables without sending messages, changing permissions or starting a routine.

Other tables and their queries belong to topic packages. Start with
[members](../people/members/README.md), [conversations](../conversations/feed/README.md),
[memory facts](../memory/facts/README.md), [tool policy](../tools/policy/README.md),
[budgets](../budgets/README.md) or [audit history](../audit/history/README.md).
The [Projections guide](../README.md) introduces the wider domain.

## Processes it handles

1. **A change is saved.** A worker reads the event and updates the matching tables.
   The table changes and worker position commit together, so a failed update leaves
   the event available to try again. Live workers can resume an interrupted read.
   A missing event stops the worker. A manual rebuild stops on either problem.
2. **A person opens a chat.** The server reads the newest visible messages and can
2. **A review checks for routines.** The caller asks whether a silo has any saved routines.
   The answer includes a check that the table is up to date. The caller can check
   again after preparing a review or a removal.
3. **An operator rebuilds the Routine tables.** Replay reads saved events and restores the tables.
   Readers and workers stay stopped until the entire rebuild has committed.
   An interrupted rebuild is rolled back. Rebuilding never repeats outside actions.
   The [rebuild package](../rebuild/README.md) explains how other live tables are replaced together.

## How to run or test it

Run these commands from the repository root. Focused tests need the local NATS test server;
[README.robot.md](README.robot.md#test-dependencies) explains database setup.

```sh
nice -n 10 npm run typecheck -w libs/projections/main
sh scripts/fetch-nats.sh
nice -n 10 npx vitest run libs/projections/main/test --maxWorkers=2
```

With an initialised `ProjectionRunner` named `runner`, fill the member tables:

```ts
import { members } from '@opencrane/projections-people-members';

await runner.initialise(members);
await runner.run(members);
```

The [complete example](README.robot.md) shows how to connect and close the services.
The connection helper in the [database package](../database/README.md) also accepts a pool size
for callers that run more work at once.

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [README.robot.md](README.robot.md): table contracts, settings, recovery and tests.
- [Event store](../../event-store/README.md): saved events used to build tables.
- [Background workers](../../../apps/ops/README.md): running workers and replay commands.
- [Why NATS holds the event log](../../../docs/adr/0001-event-store-nats-jetstream.md).
- [Glossary](../../../GLOSSARY.md): plain meanings of shared terms.
