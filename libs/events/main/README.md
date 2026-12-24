# Events

## What this is

The list of every kind of event OpenCrane records, and the exact data each one carries.
An [event](../../../GLOSSARY.md#event) is a saved record of something that happened.
This library checks the records and their data. It keeps older records readable.
It includes add-on requests and each person’s Allow, Ask or Block choices for tools.
It does not save events or decide who may act.

## Where it fits

This package belongs to the event core. [libs/event-store](../../event-store/README.md)
checks events with it before saving or returning them.
Other libraries and apps use the same definitions to read saved changes and check record IDs.
Node callers also share SHA-256 hex digests for saved data and deployment checks.

```mermaid
flowchart LR
  store["libs/event-store<br/>saved event log"] -.->|checks events and tool choices| events["libs/events<br/>event definitions"]
  projections["libs/projections<br/>read tables"] -.-> events
  handlers["libs/handlers<br/>background jobs"] -.-> events
  server["apps/server<br/>back end"] -.->|events, Memory definition and Node digests| events
  models["libs/models<br/>AI access rules"] -.->|checks tool lists and team references| events
  authz["libs/authz<br/>access checks"] -.->|reads older grant references| events
  computer["apps/computer<br/>assistant computers"] -.->|session, persona and failure checks| events
  protocol["libs/protocol<br/>browser contracts"] -.->|IDs, add-on fields, personal choices and web domains| events
```

## What it is responsible for

- Define each event's type, data and shared details, such as its id and time.
- Define which tool list a running gateway has confirmed it loaded.
- Share record ID checks with the apps and libraries that accept the same format.
- Keep the original [identifier conversion](src/legacy-identifier.ts) for older access records.
- Share the short failure reasons that computers report to the server.
- Share the same text checks for approved personas and saved memories.
- Share SHA-256 hex digests through a separate Node entrypoint.
- Reject unknown event types and badly formed records.
- Check [selected event fields](src/envelope.ts) using the schema supplied by their reader.
- Record when the virus list was overdue for a member's attachment.
- Keep older records readable during [replay](../../../GLOSSARY.md#replay).
- Name the background jobs that follow each kind of saved change.
- Share the built-in Memory tool definitions used by installation and the server.
- Rebuild routine definitions and preview their scheduled dates without starting work.
- Derive session settings and tool choices from saved facts.
- Bound conversation prose to text PostgreSQL can store, keep memory and personal answers encrypted, and exclude credentials.

## Processes it handles

1. **A caller checks an event.** The library checks its type and data.
   The caller gets either a checked record or a reason for refusal.
2. **A developer adds an event type.** They update the registry and event catalogue
   together. The catalogue check reports any difference between their event lists.
3. **A caller rebuilds a routine.** The library reads its saved changes and returns
   its definition and run facts. It grants no access and starts no work.
4. **A caller previews a schedule.** The library returns future dates and warnings
   about clock changes. It saves nothing.

## How to run or test it

Run these commands from the repository root:

```sh
nice -n 10 npm run typecheck -w libs/events/main
nice -n 10 npx vitest run libs/events/main/test --maxWorkers=2
nice -n 10 npm run check:events
```

For example, an unknown event type is refused:

```ts
import { parseEventByType } from '@opencrane/events';

const result = parseEventByType({ type: 'not.registered' });
// Expect result.success to be false.
```

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [README.robot.md](README.robot.md): exact contracts, limits and test details.
- [Event catalogue](../../../docs/architecture/events.md): what each event means and triggers.
- [Event store](../../event-store/README.md): where events are saved.
- [Why NATS JetStream holds the event log](../../../docs/adr/0001-event-store-nats-jetstream.md).
- [Glossary](../../../GLOSSARY.md): plain meanings of shared terms.
