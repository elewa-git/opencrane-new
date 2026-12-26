# Shared assistants

## What this is

Create shared assistants and check who can see them or start work.
An administrator chooses a name,
the group that owns the assistant, who pays and which models and tools it may
use. The group paying for the work can differ from the group using it.

## Where it fits

This part of [Agents](../README.md) runs inside [Server](../../../apps/server/README.md).
[People](../../people/README.md) and [Authz](../../authz/README.md) supply membership
and access checks. [Model pricing](../../models/pricing/README.md) lists the available models.
[Event Store](../../event-store/README.md) records the choice in NATS JetStream.
[Ops](../../../apps/ops/README.md) assigns the computer. When a member asks
which assistants they can use, Server supplies a list from PostgreSQL.
[Conversations](../../conversations/README.md) checks access to each assistant.
Saved computer events show whether it is busy.

```mermaid
flowchart LR
  server["Server"] -.->|creates or lists| shared["Shared assistants"]
  shared -.->|checks visibility| chat["Conversations"]
  shared -->|checks progress| db["PostgreSQL"]
  shared -.->|checks membership and access| people["People and Authz"]
  shared -.->|checks models| models["Model pricing"]
  shared -.->|records assistant.created| store["Event Store"]
  ops["Ops"] -.->|reacts to saved creations| store
```

## What it is responsible for

- Show members only the assistants they can see and whether they can start a chat.
- Validate the administrator’s choices and check access before saving them.
- Record the group, payer and grants in a single creation event.
- Recognise a repeated request and return its original result.

## Processes it handles

**An administrator creates an assistant.** Server passes the signed-in member
and the request to this command. If access changes during the check, the
command refuses the write. After a successful save, Ops can claim a computer.

**A member changes group.** An assistant may still appear in the list when
the member cannot start another chat. A new session requires membership of
both the group that owns the assistant and the group that pays for its work.

**The reply is lost.** Repeating the same command returns the saved change
identifier. A different actor or different choices under that identifier
cause a conflict.

## How to run or test it

Run from the repository root with Docker, PostgreSQL and NATS available.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents-shared
nice -n 10 npx vitest run apps/server/test/conversations/shared/shared-assistant.test.ts
```

The [assistant route](../../../apps/server/src/assistants/routes.ts) supplies the
store, access binding, member and request.

```ts
import { createSharedAssistant } from '@opencrane/agents-shared';

const receipt = await createSharedAssistant(store, binding, memberId, request);
```

## Where to read more

- [Creation and visibility](src/README.md) shows where the checks happen.
- [Request and retry rules](README.robot.md) describe the inputs and result.
- [Computer lifecycle](../../computers/lifecycle/src/README.md) explains how a saved assistant gets a computer.
