# Decision audit

## What this is

Save one permission decision before releasing a permit.
An assistant may need a member's approval to use a tool. A reviewer must
be able to tell which request was checked, what was decided and whether
anyone had to approve it.

## Where it fits

This part of [Models and spending](../README.md) records the result of
the [call checks](../main/src/decision.ts). It uses the same request ID
when recovering a reservation. [Event Store](../../event-store/main/README.md)
saves the decision in the silo log. The writer has no database or listener.

```mermaid
flowchart LR
  checks["Models<br/>access checks"] -.-> audit["Decision audit<br/>one request"]
  audit -.-> records["Events<br/>decision fields"]
  audit -->|append if the stream is empty| store["Event Store<br/>silo log"]
  store -->|save record| nats["NATS JetStream"]
```

## What it is responsible for

Keep each request's checked identity, conversation and tool details together.
A refusal may arrive before the caller proves its identity. In that case
the record leaves out the unverified member and assistant.

## Processes it handles

A caller asks for a decision. The writer saves the outcome in a new stream
and returns the event ID. If the record is invalid, the log is unavailable
or another outcome has already been saved, the caller gets no permit.
The [tool dispatcher](../main/src/mcp-dispatch.ts) handles the actual call.

## How to run or test it

Run these checks at the repository root with the local NATS test binary installed.

```sh
nice -n 10 npm run typecheck -w @opencrane/models-decision-audit
nice -n 10 npx vitest run libs/models/decision-audit/test
```

Create a writer for a single tool request. Construction alone saves nothing.

```ts
import type { EventStore } from '@opencrane/event-store/jetstream';
import { DecisionRoute } from '@opencrane/events-decisions';
import { DecisionAudit } from '@opencrane/models-decision-audit';

function toolAudit(store: EventStore, silo: string)
{
  return new DecisionAudit(store, silo, DecisionRoute.Mcp);
}
```

## Where to read more

See the [writer](src/README.md), [tests](test/README.md) and
[exact append contract](README.robot.md).
