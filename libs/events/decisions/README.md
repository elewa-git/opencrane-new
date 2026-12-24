# Permission and tool dispatch records

## What this is

Identify saved permission decisions and tool dispatch records.
A member may see that a tool call was allowed before the tool ever receives it.
Use these event names to distinguish the permission decision from the saved
account of the call.

## Where it fits

Within [Events](../README.md), the [registry](../main/README.md) uses the
names when it registers a decision, a dispatch start and its eventual outcome.
[Protocol](../../protocol/main/src/chat.ts) uses them when checking rows for
the chat feed. Both can import the names without opening a connection to the
silo or loading a service.

```mermaid
flowchart LR
  registry["libs/events/main<br/>event registry"] -.-> names["libs/events/decisions<br/>decision event names"]
  chat["libs/protocol/main<br/>chat feed"] -.-> names
```

## What it is responsible for

Keep the event names, routes and outcomes used by existing silos stable.
A pending decision must stay distinct from an approval. The [gateway](../../../apps/agent-gateway/README.md)
carries requests. A saved record describes a past action and grants no new permission.

## Processes it handles

A chat reader checks the event name before selecting the right fields. The
[decision record](../main/src/decision-events.ts) includes the outcome.
The [dispatch record](../main/src/registry.ts) describes what happened to the call.

## How to run or test it

Run these commands at the repository root. They need no running services.

```sh
nice -n 10 npm run typecheck -w libs/events/decisions
nice -n 10 npx vitest run libs/events/decisions/test
nice -n 10 npm run check:events
```

Use the name to identify a decision among rows in a chat feed.

```ts
import { DecisionEventType } from '@opencrane/events-decisions';

const isDecision = (rowType: string) => rowType === DecisionEventType.Recorded;
```

## Where to read more

See the [saved names](src/README.md), [compatibility tests](test/README.md)
and [exact contract](README.robot.md).
