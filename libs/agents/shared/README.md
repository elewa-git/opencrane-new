# Shared assistants

## What this is

Create a shared assistant for a group. An administrator chooses a name,
the group that owns the assistant, who pays and which models and tools it may
use. The group paying for the work can differ from the group using it.

## Where it fits

This part of [Agents](../README.md) runs inside [Server](../../../apps/server/README.md).
[People](../../people/README.md) and [Authz](../../authz/README.md) supply membership
and access checks. [Models](../../models/README.md) identifies the available models.
[Event Store](../../event-store/README.md) records the choice in NATS JetStream.
[Ops](../../../apps/ops/README.md) handles the computer separately.

```mermaid
flowchart LR
  server["Server"] -.->|requests creation| shared["Shared assistants"]
  shared -.->|checks membership and access| people["People and Authz"]
  shared -.->|checks models| models["Models"]
  shared -.->|records assistant.created| store["Event Store"]
  ops["Ops"] -.->|reacts to saved creations| store
```

## What it is responsible for

- Validate the administrator’s choices and check access before saving them.
- Record the group, payer and grants in a single creation event.
- Recognise a repeated request and return its original result.

## Processes it handles

**An administrator creates an assistant.** Server passes the signed-in member
and the request to this command. If access changes during the check, the
command refuses the write. After a successful save, Ops can claim a computer.

**The reply is lost.** Repeating the same command returns the saved change
identifier. A different actor or different choices under that identifier
cause a conflict.

## How to run or test it

Run from the repository root with Docker, PostgreSQL and NATS available.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents-shared
nice -n 10 npx vitest run apps/server/test/shared-assistant.test.ts
```

The [assistant route](../../../apps/server/src/assistants/routes.ts) supplies the
store, access binding, member and request.

```ts
import { createSharedAssistant } from '@opencrane/agents-shared';

const receipt = await createSharedAssistant(store, binding, memberId, request);
```

## Where to read more

- [Creation command](src/README.md) shows where the checks happen.
- [Request and retry rules](README.robot.md) describe the inputs and result.
- [Computer lifecycle](../../computers/main/src/lifecycle/README.md) explains how a saved assistant gets a computer.
