# Add-on request lists

## What this is

Show members their add-on requests and administrators the review queue for their installation.
A member asks for a tool. An administrator can point them to a reviewed
service or explain why the organisation declined the request.

## Where it fits

This package belongs to [Tool projections](../README.md).
The [Ops catalogue worker](../../../../apps/ops/src/projector/README.md)
reads saved [requests and answers](../../../events/tools/requests/README.md)
and updates a PostgreSQL table. The [Server routes](../../../../apps/server/src/integrations/requests/README.md)
check the caller's current role before returning the list.

```mermaid
flowchart LR
  log["Event log"] -->|requests and answers| ops["Ops catalogue worker"]
  ops -->|one saved change| requests["Add-on request lists"]
  requests -->|store details and replies| db["PostgreSQL"]
  db -->|requests and member names| requests
  server["Server"] -->|member ID or full queue| requests
  requests -.->|check rows| reply["Add-on messages"]
  requests -->|newest first| server
```

## What it is responsible for

- Keep one copy of each request per installation.
- Attach the selected service or the reason for declining. Keep the
  administrator's identity out of the displayed answer.
- Load one member's requests or the complete queue. The caller must
  check access to those rows.

## Processes it handles

**A member checks a request.** Server gives the reader the member ID
from the session. The member sees the saved answer when it is available.

**An administrator opens the queue.** Server reads the list without a
member filter and adds the reviewed tool choices. The [commands](../../../tools/addons/README.md)
check an administrator's decision before saving it.

**An operator rebuilds the list.** The worker reads the event log again.
Rebuilding never grants access or installs a tool.

## How to run or test it

From the repository root, use a disposable PostgreSQL server whose
`PG_TEST_URL` allows the test to create and drop a database.

```sh
nice -n 10 npm run typecheck -w @opencrane/projections-tools-addons
nice -n 10 npx vitest run --maxWorkers=1 libs/projections/tools/addons/test
```

The catalogue worker uses the existing projection runner.

```ts
import type { ProjectionRunner } from '@opencrane/projections/runner';
import { addonRequests } from '@opencrane/projections-tools-addons';

async function updateRequests(runner: ProjectionRunner)
{
  await runner.initialise(addonRequests);
  await runner.run(addonRequests);
}
```

## Where to read more

- [Source](src/README.md) explains the worker and reader.
- [Tests](test/README.md) cover matching IDs and private answers.
- [Storage and access](README.robot.md) describes the saved fields and read checks.
- [Add-on messages](../../../protocol/tools/addons/README.md) defines what Web can receive.
