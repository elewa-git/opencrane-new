# Tool catalogue records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Tool events](../README.md) › Tool catalogue records

**Adding a tool server to an organisation**

Inspect the server's tools → **Review accounts and access modes** → Publish the reviewed list

## What this is

An administrator needs to know what a new server offers before anyone relies on it. These
checks cover the list of tools the server reports, the administrator's review and the final
publication. The administrator can see which tools were accepted and why others were
rejected.

## Where it fits

These [Events](../../README.md) contracts run in memory in the browser and in
the customer installation. [Protocol](../../../protocol/tools/policy/src/integrations.ts)
checks the catalogue shown in settings. The [event registry](../records/src/mcp-events.ts)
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

### Business logic

```mermaid
flowchart TD
  decision{"Does the request match the reviewed revision and settings?"} -->|Yes| yesPath["Continue with publication"]
  decision -->|No| noPath["Reject the publication request"]
```

- An inspection may last at most five minutes, and a failed one records its reason without
  extending the earlier expiry.
- A dated record with a missing expiry is rejected and a retry cannot repair it, while older
  records with neither date stay readable.
- A publication request must match the revision and settings the administrator reviewed.
- Publishing the list gives no member permission to run a tool.

## What it is responsible for

- Check the identifiers, counts, tool definitions and rejection codes.
- Match saved hosted runs to one container, one workload generation and a
  [supported image platform](../registration/src/platform.ts) during replay.
  No service records new hosted starts.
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
[gateway configuration](../../../tools/gateway/configuration/src/gateway-configuration.ts)
checks the request against the reviewed revision. Publication alone gives
no member permission to run a tool.

## How to run or test it

Run from the repository root. The [local examples](test/README.md) exercise both
publication formats. The [registry tests](../../../../tests/events/tools/README.md)
check the stored records and the browser contract checks the settings reply.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-catalogue
nice -n 10 npx vitest run --maxWorkers=1 libs/events/tools/catalogue/test
nice -n 10 npx vitest run --maxWorkers=1 tests/events/tools/test libs/protocol/tools/policy/test
```

```ts
import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';

const catalogue = mcpServerDiscoveredDataSchema.parse(record.data);
```

## Where to read more

- [Accepted fields and limits](README.robot.md) explains compatibility with older records.
- [Saved policy](../../../projections/tools/policy/src/tool-review.logic.ts) checks the evidence during replay.
- [Event catalogue](../../../../docs/architecture/events.md) describes the follow-up work.
