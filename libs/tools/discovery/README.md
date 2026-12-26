# Tool discovery

## What this is

Read a tool server’s capabilities and collect every page of its catalogue for review.
An administrator needs the whole list before deciding what an assistant may use.
A tool that fails a check stays out of the usable list. Its recorded revision
lets a reviewer identify the exact definition that failed.

## Where it fits

Within [Tools](../README.md), this package checks replies in memory.
The [installation worker](../../../apps/agent-gateway/src/discovery/install-worker.ts)
and the [catalogue monitor](../../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts) supply
a registered address. [Isolation](../../isolation/README.md) checks the address
and opens the HTTPS connection. A [hosted run](../catalogue/src/hosted/hosted-capture.ts)
supplies its own transport. Only the caller can save the resulting catalogue.

```mermaid
flowchart LR
  gateway["Agent Gateway<br/>installation worker"] -.-> client["Discovery<br/>remote reader"]
  refresh["Catalogue<br/>scheduled review"] -.-> client
  client -.-> isolation["Isolation<br/>HTTPS checks"]
  gateway -.-> inventory["Discovery<br/>complete list"]
  refresh -.-> inventory
  hosted["Hosted capture<br/>checked workload"] -.-> inventory
  inventory -.-> events["Events<br/>catalogue rules"]
  inventory -.-> ajv["Ajv<br/>JSON Schema checks"]
```

## What it is responsible for

- Ask for server details and tool definitions without sending a member's credentials.
- Use the earliest expiry across the replies, up to
  [five minutes](../../events/tools/catalogue/README.md) from the first request.
- Check each definition against the event fields and its declared JSON schemas.
- Refuse incomplete lists, repeated pages and conflicting names.
- Keep the exact submitted numbers when reviewing the declared cost.

## Processes it handles

A server can return a cursor with one page. The reader uses it to request
the next page. If a cursor repeats, the reader refuses the list so the
administrator never reviews a partial catalogue. Discovery cannot run a tool
or grant an assistant access.

## How to run or test it

Run from the repository root with the local NATS test binary available.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-discovery
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/discovery/test
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/catalogue/mcp-discovery.test.ts
```

A reader supplies the operation that contacts the registered server.

```ts
import { discoverInventory } from '@opencrane/tools-discovery/inventory';

export async function inspectTools(call: Parameters<typeof discoverInventory>[0])
{
  const catalogue = await discoverInventory(call);
  return catalogue.toolCount;
}
```

## Where to read more

- [Field rules and limits](README.robot.md) explain what a reply must contain.
- [Source guide](src/README.md) lists the modules behind each check.
- [Reply examples](test/README.md) cover malformed responses and precise amounts.
- [Catalogue](../catalogue/README.md) shows how a reviewed list reaches the gateway.
