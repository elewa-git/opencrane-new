# Add-on request lists

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Tool projections](../README.md) › Add-on request lists

**Getting a tool for your organisation**

Member asks for a tool → **Request joins the review queue** → Member reads the answer

## What this is

A member who asks for a tool needs to know what happened to the request. Administrators need
one queue showing what people in their installation have asked for. This package keeps both
lists, including the reviewed service suggested or the reason for declining.

## Where it fits

The Ops catalogue worker saves each request and answer to the table, and Server reads the
rows after checking the caller's current role.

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

### Business logic

```mermaid
flowchart TD
  decision{"Has an administrator answered the request?"} -->|Yes| yesPath["Show the service or reason for declining"]
  decision -->|No| noPath["Show the request without an answer"]
```

- Each installation keeps one copy of a request.
- An answer carries either the selected service or the reason for declining, and the
  administrator's identity stays out of what is displayed.
- Members receive only their own requests, while administrators can open the complete queue.
- An operator can rebuild the list from the event log, but rebuilding never grants access or
  installs a tool.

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
