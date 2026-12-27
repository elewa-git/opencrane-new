# Tool discovery

## What this is

Validate MCP discovery replies and tool definitions, and send approved requests over HTTPS.
An administrator needs the whole list before deciding what an assistant may use.
A tool that fails a check stays out of the usable list. Its recorded revision
lets a reviewer identify the exact definition that failed.

## Where it fits

Within [Tools](../README.md), this package checks replies in memory.
The [installation worker](../../../apps/agent-gateway/src/discovery/install-worker.ts)
and the [catalogue monitor](../../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts) supply
a registered address. [Isolation](../../isolation/README.md) checks the address
and opens the HTTPS connection. [Egress](../../events/egress/README.md)
names the failures that can stop discovery. A [hosted run](../hosted/capture/src/hosted-capture.ts)
supplies its own transport. The [catalogue agent](../../agents/catalogue/README.md)
decides when to request each page. Only the caller can save the resulting list.

```mermaid
flowchart LR
  gateway["Agent Gateway<br/>installation worker"] -.-> client["Discovery<br/>remote reader"]
  refresh["Catalogue<br/>scheduled review"] -.-> client
  client -.-> isolation["Isolation<br/>HTTPS checks"]
  gateway -.-> agent["Catalogue agent"]
  refresh -.-> agent
  agent -.-> checks["Discovery<br/>reply and tool checks"]
  checks -.-> events["Events<br/>catalogue rules and HTTPS refusals"]
  checks -.-> ajv["Ajv<br/>JSON Schema checks"]
```

## What it is responsible for

- Ask for server details and tool definitions without sending a member's credentials.
- Check the result type, server identity and version for each response.
- Check each definition against the event fields and its declared JSON schemas.
- Reject incomplete replies and requests with an invalid page cursor.
- Keep the exact submitted numbers when reviewing the declared cost.

## Processes it handles

A server can return a cursor with one page. The catalogue agent uses it to request
the next page. Gateway checks that the request asks for a list before it sends
a cursor. Discovery cannot run a tool or grant an assistant access.

## How to run or test it

Run from the repository root with the local NATS test binary available.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-discovery
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/discovery/test
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/catalogue/mcp-discovery.test.ts
```

Gateway checks a page request before sending it.

```ts
import { InventoryMethod } from '@opencrane/protocol-tools-requests/inventory';
import { discoveryRequestSchema } from '@opencrane/tools-discovery/validation';

export function nextPage(cursor: string)
{
  const request = { method: InventoryMethod.List, cursor };
  return discoveryRequestSchema.parse(request);
}
```

## Where to read more

- [Field rules and limits](README.robot.md) explain what a reply must contain.
- [Source guide](src/README.md) lists the modules behind each check.
- [Reply examples](test/README.md) cover malformed responses and precise amounts.
- [Catalogue](../catalogue/README.md) shows how a reviewed list reaches the gateway.
