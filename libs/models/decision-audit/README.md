# Decision audit

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Decision audit

**Recording a permission decision**

Receive the permission outcome → **Save the decision** → Return the event ID

## What this is

An assistant may need a member's approval before it uses a tool. If someone questions that
call later, a reviewer needs to see which request was checked, what was decided and whether
anyone had to approve it. This library saves that record before a permit can be released.

## Where it fits

The access checks in Models ask for the record to be saved and release a permit only after
the saved event ID comes back.

This part of [Models and spending](../README.md) records the result of
the [call checks](../decisions/handler/src/decision.ts). It uses the same request ID
when recovering a reservation. [Event Store](../../event-store/main/README.md)
saves the decision in the silo log. The writer has no database or listener.

```mermaid
flowchart LR
  checks["Models<br/>access checks"] -.-> audit["Decision audit<br/>one request"]
  audit -.-> records["Events<br/>decision fields"]
  audit -->|append if the stream is empty| store["Event Store<br/>silo log"]
  store -->|save record| nats["NATS JetStream"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Was this the first valid outcome saved?"} -->|Yes| yesPath["Return the event ID"]
  decision -->|No| noPath["Give no permit"]
```

- Each request can have one saved outcome, and a second outcome for the same request is
  refused.
- A request refused before the caller proves its identity is still recorded, with the
  unverified member and assistant left out.
- Recovering a reservation uses the same request ID, so the held money can be matched to its
  decision.

## What it is responsible for

Keep each request's checked identity, conversation and tool details together.
A refusal may arrive before the caller proves its identity. In that case
the record leaves out the unverified member and assistant.

## Processes it handles

A caller asks for a decision. The writer saves the outcome in a new stream
and returns the event ID. If the record is invalid, the log is unavailable
or another outcome has already been saved, the caller gets no permit.
The [tool dispatcher](../../tools/mcp/sender/src/mcp-dispatch.ts) handles the actual call.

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
