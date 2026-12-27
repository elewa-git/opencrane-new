# Tool server registration

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Tool events](../README.md) › Tool server registration

**Adding a tool server to an organisation**

Choose a service or image → **Register where the tool comes from** → Inspect the tools it offers

## What this is

An organisation can add a tool that runs elsewhere, or host one from a packaged image. The
two need different checks before use. Registration records which kind was chosen and
identifies the exact address or image.

## Where it fits

The [Events registry](../records/src/mcp-events.ts) checks the saved source
before accepting a registration. The [event parser](../../main/src/parse.ts)
uses the same package to check that each server change belongs to the right stream.
The [catalogue projection](../../../projections/tools/register/src/mcp-catalogue.ts)
also uses this [Events](../../README.md) package to show a server to an administrator.
These checks run in memory.

```mermaid
flowchart LR
  events["Event registry and parser"] -.-> registration["Tool server registration"]
  view["Catalogue projection"] -.-> registration
  registration -.-> principal["Event envelope<br/>member identity"]
  registration -.-> egress["Egress<br/>public host and port"]
  registration -.-> credentials["Startup credential checks"]
  registration -.-> zod["Zod address checks"]
  view -->|Show address or image| settings["Organisation settings"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the tool hosted from an image?"} -->|Yes| yesPath["Check its registry and digest"]
  decision -->|No| noPath["Check its remote address"]
```

- Image checks start only when the named member also issued the recorded command.
- If no version is reported, a hosted tool is shown by part of its digest, while a remote
  service shows its host without the full address.

## What it is responsible for

Check a remote address before the URL parser can remove whitespace. For a hosted
image, require the registry and a digest that identifies the exact image.
The [first installation](src/installation.ts) also checks the platform and
the [public destination](../../egress/README.md) requested by the administrator.
The [saved registration](src/server.ts) rejects a request to install a hosted
image when it also declares [startup credentials](../credentials/README.md).
[Image checks](../../../tools/hosted/registration/src/hosted-image-check.ts) start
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
nice -n 10 npx vitest run tests/events/contracts/test/registry.test.ts
nice -n 10 npx vitest run tests/events/registry/test/security-rules.test.ts
```

```ts
import { ToolServerSource } from '@opencrane/events-tools-registration/source';

const requiresImage = registration.kind === ToolServerSource.Hosted;
```

## Where to read more

See the [source guide](src/README.md), [registration contract](README.robot.md)
and [event catalogue](../../../../docs/architecture/events.md).
