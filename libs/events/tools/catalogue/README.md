# Tool discovery records

## What this is

Check the catalogue a tool server reports and the dates of its last inspection.
An administrator can see which tools were accepted and why others were rejected.
A saved catalogue alone grants no permission to use a tool.

## Where it fits

These [Events](../../README.md) contracts run in memory in the browser and in
the customer installation. [Protocol](../../../protocol/main/src/integrations.ts)
checks the catalogue shown in settings. The [event registry](../../main/src/mcp-events.ts)
loads the same checks for discovery and refresh events. [Tools](../../../tools/catalogue/README.md)
decides when to inspect a server. Importing the checks opens no connection.

```mermaid
flowchart LR
  settings["Protocol<br/>settings replies"] -.-> discovery["Catalogue<br/>discovery records"]
  registry["Events<br/>saved changes"] -.-> discovery
  projection["Projections<br/>tool policy"] -.-> discovery
  discovery -.-> fields["Fields<br/>cents and identifiers"]
```

## What it is responsible for

- Check the identifiers, counts, tool definitions and rejection codes.
- Bind a hosted run to one container and one workload generation.
- Check the dates supplied with an inspection.

## Processes it handles

A server reports its tools. The writer checks the fields and then
[compares the recorded revisions](../../main/src/mcp-catalogue.ts) before
accepting the record. A missing expiry on a dated record fails validation.
A retry cannot make those dates valid. Older records without either date
remain readable.

## How to run or test it

Run from the repository root. The [registry tests](../../main/test/README.md)
check the stored records and the browser contract checks the settings reply.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-catalogue
nice -n 10 npx vitest run libs/events/main/test libs/protocol/main/test
```

```ts
import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';

const catalogue = mcpServerDiscoveredDataSchema.parse(record.data);
```

## Where to read more

- [Accepted fields and limits](README.robot.md) explains compatibility with older records.
- [Saved policy](../../../projections/main/src/tool-policy.ts) checks the evidence during replay.
- [Event catalogue](../../../../docs/architecture/events.md) describes the follow-up work.
