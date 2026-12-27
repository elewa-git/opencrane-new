# Catalogue agent

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Agents](../README.md) › Catalogue agent

**Adding a tool server for assistants**

Register the server → **Collect and check its tool list** → Review the tools

## What this is

An administrator needs to see everything a tool server offers before deciding what an
assistant may use. This agent reads the server's description, gathers every page of its tool
list and checks each reply. It can make only those two kinds of request, and it never
receives the server's address or password.

## Where it fits

Agent Gateway starts the agent during installation or a refresh, and the calling worker
decides when to save the finished list.

Within [Agents](../README.md), this fixed task runs inside
[Agent Gateway](../../../apps/agent-gateway/README.md).
Gateway selects the registered server and supplies a function that can read
one reply. The agent receives no address, password or model. It checks the
reply with [Tool discovery](../../tools/discovery/README.md) and returns a
complete snapshot to its caller. The caller decides when to save it.

```mermaid
flowchart LR
  install["Gateway<br/>installation"] -.->|starts| agent["Catalogue agent"]
  watch["Gateway<br/>refresh"] -.->|starts| agent
  agent -->|method and cursor| client["Gateway<br/>registered target"]
  client -->|HTTPS| mcp["Tool server"]
  agent -.->|checks definitions| checks["Tool discovery"]
  agent -.->|computes digest| revisions["Event revisions"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the catalogue complete, valid and within the size limits?"} -->|Yes| yesPath["Return the checked list"]
  decision -->|No| noPath["Refuse the catalogue"]
```

- Server details are requested first, followed by each page of tools.
- Every remote request needs a fresh permission decision, and an installation also checks
  its temporary permission before each page.
- A catalogue that is incomplete, malformed or too large is refused, and a failed request
  leaves the caller with no list to publish.
- A rejected tool is explained separately, while accepted tools keep their exact definition
  and revision.
- The list's lifetime starts at the first request, so slow later pages use up some of that
  time.

## What it is responsible for

- Request server details before asking for tools.
- Count the lifetime from the first request, even if later pages take time.
- Keep the exact definition and revision of each accepted tool.
- Explain rejected tools separately and refuse an incomplete catalogue.

## Processes it handles

For a new registration the [installation worker](../../../apps/agent-gateway/src/discovery/install-worker.ts)
checks its temporary permission before each page. The
[refresh worker](../../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts)
supplies a reader for an existing registration. Both workers require a fresh
[decision](../../tools/catalogue-approval/README.md) before each remote request.
A failed request gives the caller no list to publish.

## How to run or test it

From the repository root, run the examples without a live tool server.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents-catalogue
nice -n 10 npx vitest run --maxWorkers=1 libs/agents/catalogue/test
```

Gateway supplies the authorised reader.

```ts
import { discoverInventory } from '@opencrane/agents-catalogue/discover';
import type { InventoryCall } from '@opencrane/tools-discovery/types';

export async function countTools(read: InventoryCall)
{
  const catalogue = await discoverInventory(read);
  return catalogue.toolCount;
}
```

## Where to read more

- [Request rules and limits](README.robot.md) list the exact checks.
- [Source](src/README.md) explains how a complete snapshot is formed.
- [Tests](test/README.md) describe the supplied examples.
- [Tool catalogue](../../tools/catalogue/README.md) handles the saved record.
