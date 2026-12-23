# Tools and accounts

## What this is

Discover remote tools, prepare gateway settings and renew personal tool access.
A tool server describes what an assistant can do. An admin reviews those
descriptions before making the tools available. A person may also need to
connect their own account.

## Where it fits

This back-end library serves the server and background workers. The server asks
for tool descriptions and prepares personal accounts before a chat turn.
Workers use the saved publication event to prepare settings for the
[AI gateway](../../GLOSSARY.md#agentgateway-ai-gateway).

```mermaid
flowchart LR
  server["apps/server<br/>chat and settings"] -.-> tools["libs/tools<br/>tools and accounts"]
  ops["apps/ops<br/>background workers"] -.-> tools
  tools -.-> models["libs/models<br/>network and gateway operations"]
  tools -.-> store["libs/event-store<br/>saved publications"]
  tools -.-> events["libs/events<br/>publication details"]
  tools -.-> handlers["libs/handlers<br/>background jobs"]
  tools -.-> projections["libs/projections<br/>database lock"]
  tools -.-> logs["libs/observability<br/>error reporting"]
```

## What it is responsible for

- Ask a remote server which tools it offers and check that the reply matches the request.
- Confirm that a publication was saved before preparing gateway settings.
- Keep other tools available if renewal fails for one personal account.

## Processes it handles

1. **An admin registers a remote server.** The server requests its descriptions
   through this library. The admin can then review the exact tool definitions.
2. **An admin publishes a catalogue.** A background job checks the saved event.
   It prepares settings under the same lock that protects delivery to the gateway.
3. **A person starts a chat turn.** The caller supplies a renewal operation when
   needed. If renewal fails, the library leaves that server out of the list.
   The caller still checks access to the remaining tools.

## How to run or test it

Run these commands from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/tools
nice -n 10 npx vitest run apps/server/test/inventory.test.ts apps/server/test/bridge-turn-tools.test.ts
nice -n 10 node --experimental-strip-types --test infra/dev-stack/stage-b-local.test.ts
```

Given a saved address, a network client and a cancellation signal, request
the first page of tool definitions.

```ts
import { remoteRequest } from '@opencrane/tools';

const page = await remoteRequest(locator, 'tools/list', undefined, network, signal);
```

## Where to read more

- [Library contracts](README.robot.md) explain the limits and failure cases.
- [Server integrations](../../apps/server/src/integrations/README.md) cover registration and review.
- [Background workers](../../apps/ops/README.md) explain how jobs run.
- [Models](../models/README.md) checks tool calls and applies spending rules.
