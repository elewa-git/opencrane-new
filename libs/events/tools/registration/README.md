# Tool server registration

## What this is

Identify a tool server by a remote address or a pinned image.
When an administrator registers a server, its source determines what its
address means and what the organisation will have to check before using it.

## Where it fits

The [Events registry](../../main/src/mcp-events.ts) checks the saved source
before accepting a registration. The [catalogue projection](../../../projections/main/src/mcp-catalogue.ts)
uses it when showing the server to an administrator. Both use this small
[Events](../../README.md) package in memory.

```mermaid
flowchart LR
  events["Events registry"] -.-> registration["Tool server registration"]
  view["Catalogue projection"] -.-> registration
  registration -.-> principal["Event envelope<br/>member identity"]
  registration -.-> egress["Egress<br/>public host and port"]
  registration -.-> credentials["Startup credential checks"]
  registration -.-> zod["Zod address checks"]
  view -->|Show address or image| settings["Organisation settings"]
```

## What it is responsible for

Check a remote address before the URL parser can remove whitespace. For a hosted
image, require the registry and a digest that identifies the exact image.
The [first installation](src/installation.ts) also checks the platform and
the [public destination](../../egress/README.md) requested by the administrator.
The [saved registration](src/server.ts) rejects a request to install a hosted
image when it also declares [startup credentials](../credentials/README.md).
[Image checks](../../../tools/catalogue/src/hosted/hosted-image-check.ts) start
only when the named member also issued the recorded command.
Leave contact with the service and image inspection to [Tools](../../../tools/catalogue/README.md).
The [catalogue contracts](../catalogue/README.md) describe the tools found later.

## Processes it handles

When a server reports no version, the catalogue can still identify a hosted
installation by part of its image digest. For a remote service, the settings
page shows the host without disclosing the full address.

## How to run or test it

Run from the repository root. The registry tests include both forms of registration.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-registration
nice -n 10 npx vitest run tests/events/registry/test/security-rules.test.ts
```

```ts
import { ToolServerSource } from '@opencrane/events-tools-registration/source';

const requiresImage = registration.kind === ToolServerSource.Hosted;
```

## Where to read more

See the [source guide](src/README.md), [registration contract](README.robot.md)
and [event catalogue](../../../../docs/architecture/events.md).
