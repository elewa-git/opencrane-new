# Tool catalogue records

## What this is

Check the tools a server reports, the review and the publication of the catalogue.
An administrator can see which tools were accepted and why others were rejected.
A saved catalogue alone grants no permission to use a tool.

## Where it fits

These [Events](../../README.md) contracts run in memory in the browser and in
the customer installation. [Protocol](../../../protocol/tools/policy/src/integrations.ts)
checks the catalogue shown in settings. The [event registry](../../main/src/mcp-events.ts)
checks the same records during replay. [Tools](../../../tools/catalogue/README.md)
decides when to inspect a server. Importing the checks opens no connection.

```mermaid
flowchart LR
  settings["Protocol<br/>settings replies"] -.-> discovery["Catalogue<br/>discovery, review and publication"]
  registry["Events<br/>saved changes"] -.-> discovery
  projection["Projections<br/>tool policy"] -.-> discovery
  tools["Tools<br/>gateway configuration"] -.-> discovery
  discovery -.-> platforms["Registration<br/>hosted image platforms"]
  discovery -.-> fields["Fields<br/>cents and identifiers"]
```

## What it is responsible for

- Check the identifiers, counts, tool definitions and rejection codes.
- Bind a hosted run to one container, one workload generation and a
  [supported image platform](../registration/src/platform.ts).
- Accept an inspection lasting at most five minutes. A failed check records
  a reason and cannot extend the previous expiry.
- Define the [account and access modes](src/modes.ts) used during review and replay.
- Check the review revision and settings digest attached to a publication request.

## Processes it handles

A server reports its tools. The writer checks the fields and then
[compares the recorded revisions](../revisions/src/mcp-catalogue.ts) before
accepting the record. A missing expiry on a dated record fails validation.
A retry cannot make those dates valid. Older records without either date
remain readable.

An administrator reviews a tool list. When the catalogue is published, the
[gateway configuration](../../../tools/catalogue/src/gateway-configuration.ts)
checks the request against the reviewed revision. Publication alone gives
no member permission to run a tool.

## How to run or test it

Run from the repository root. The [local examples](test/README.md) exercise both
publication formats. The [registry tests](../../main/test/README.md)
check the stored records and the browser contract checks the settings reply.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-catalogue
nice -n 10 npx vitest run --maxWorkers=1 libs/events/tools/catalogue/test
nice -n 10 npx vitest run --maxWorkers=1 libs/events/main/test libs/protocol/main/test
```

```ts
import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';

const catalogue = mcpServerDiscoveredDataSchema.parse(record.data);
```

## Where to read more

- [Accepted fields and limits](README.robot.md) explains compatibility with older records.
- [Saved policy](../../../projections/main/src/tool-policy.ts) checks the evidence during replay.
- [Event catalogue](../../../../docs/architecture/events.md) describes the follow-up work.
