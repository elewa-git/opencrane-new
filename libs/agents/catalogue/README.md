# Catalogue agent

## What this is

Ask Agent Gateway to read the server description and collect every page of tools for review.
An administrator needs the whole list before choosing which tools an assistant
may use. The agent can request those two operations only.

## Where it fits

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
