# Public tool listings

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Public tool listings

**Adding a tool service**

Administrator searches for a service → **Check the public listings** → Administrator reviews an address

## What this is

An administrator looking for a new service can search a public directory of tools. The reply
may list several versions of the same product or include unsuitable entries. This step picks
out the distinct addresses from the latest active listings so the administrator has a clear
set to review.

## Where it fits

Server checks the caller and search term, fetches the directory's reply and passes it here,
then returns the selected addresses to the administrator.

The [Server route](../../../apps/server/src/integrations/registry-search.ts)
checks the caller and the search term before contacting the public Model
Context Protocol (MCP) Registry. This package runs inside Server. It reads
that reply and checks addresses with [Isolation](../../isolation/README.md).
It never connects to a listed service.

```mermaid
flowchart LR
  route["Server"] -->|search| directory["Public MCP Registry"]
  directory -->|JSON reply| route
  route -->|check reply| reader["Tool listings"]
  reader -->|check HTTPS address| rules["Isolation"]
  reader -->|addresses for review| route
```

### Business logic

```mermaid
flowchart TD
  decision{"Suitable new address?"} -->|Yes| yesPath["Show for review"]
  decision -->|No| noPath["Leave out"]
```

- Oversized replies are rejected and unsuitable entries are ignored, while the remaining
  addresses keep their original order.
- When two entries share an address, only the first is shown.
- Searching changes no permissions, records no event and never connects to a listed service.
- The administrator can edit an address before registering it, and registration checks the
  network destination again before the service can be used.

## What it is responsible for

Reject oversized replies and ignore unsuitable entries. Keep the order
of the remaining addresses. Leave registration and publication to the
[tool catalogue](../catalogue/README.md).

## Processes it handles

If two entries describe the same service address, show the first one.
The [installation contract](../../protocol/tools/installation/README.md)
sets the field lengths and the number of results Web can display.
An administrator can edit the proposed address before registering it.
A search changes no permissions and writes no event. Registration checks
the network destination again before a service can be used.

## How to run or test it

Call the reader with the registry response. The Server route handles
errors and distinguishes a failed lookup from a search with no results.

```ts
import { matchingRows, readPage } from '@opencrane/tools-registry';

const page = await readPage(response);
const rows = matchingRows(page.servers);
```

Run the checks from the repository root. The route tests supply local
replies and need no network access.

```sh
nice -n 10 npm run typecheck -w libs/tools/registry
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/catalogue/registry-search.test.ts
```

## Where to read more

See [Tools and accounts](../README.md), the [reader](src/README.md) and the
[response limits](README.robot.md).
