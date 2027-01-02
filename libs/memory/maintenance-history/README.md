# Nightly Memory history

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Nightly Memory history

**Reviewing nightly Memory work**

Open a permitted collection → **Read settings and past choices** → Open one receipt

## What this is

Members may want to know why a nightly review of their saved facts was refused, or when
another could run. This package reads the settings, earlier choices and spending limits for
one collection so that Server can show them. Opening the page never starts a review.

## Where it fits

Server checks the member's session and access, asks for a page or receipt, then checks
access again before replying.

[Server](../../../apps/server/src/memory/README.md) checks the member's
session and current access. This [Memory](../README.md) package reads
the saved choices from PostgreSQL. The event log is the source of truth.
If the read tables fall behind or change during a request, the reader
refuses to assemble a page from two different versions.

```mermaid
flowchart LR
  server["Server<br/>authorised member"] -.-> reader["Nightly history"]
  reader -.-> history["Memory history<br/>position and page reference"]
  reader -.-> projection["Projections<br/>eligible revisions"]
  reader -->|reads choices| db["PostgreSQL<br/>Memory read tables"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Are the tables current and unchanged?"} -->|Yes| yesPath["Continue to the final access check"]
  decision -->|No| noPath["Refuse the page"]
```

- Only a reader allowed to see the collection can view its settings and history.
- If the saved tables fall behind or change during a request, the reader refuses the page so
  that two versions are never mixed.
- Page references belong to one member and one version of the tables, while a receipt
  reference is verified against the saved choice.
- The saved allowance appears in cents, separately from any actual spending.
- Fact text and the original night identifier stay hidden.

## What it is responsible for

- Show settings only to a reader allowed to see that scope.
- Keep page references tied to the member and version of the read tables.
- Show the saved allowance in cents separately from any actual spending.
- Hide the original night identifier and the text of facts.

## Processes it handles

When a member opens history, compare the eligible facts with the last
reviewed revisions. Read one page and confirm the original position.
For a receipt, verify its public reference against the saved choice.
Server checks current access again before returning either reply.

## How to run or test it

From the repository root, follow the [Server setup](../../../apps/server/README.md#how-to-run-or-test-it)
for the isolated test services.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-maintenance-history
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/maintenance
```

Use the authorised member and scope when requesting the first page.

```ts
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { maintenanceStatus } from '@opencrane/memory-maintenance-history';

export function firstPage(options: MemoryOptions, scope: Scope, memberId: string, secret: string)
{
  return maintenanceStatus(options, scope, memberId, secret);
}
```

## Where to read more

- [Source guide](src/README.md) identifies the page and receipt readers.
- [Technical guide](README.robot.md) describes the checks on a page.
- [Maintenance](../maintenance/README.md) owns settings changes and allowance checks.
