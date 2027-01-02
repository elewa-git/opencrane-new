# Memory history

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Memory history

**Finding a remembered fact**

Server checks access to the scope → **Find facts and check sources** → Show the page or opened fact

## What this is

Someone looking for invoice INV-12 expects to see it before INV-12-001, even if they pinned
the longer one. This package finds saved facts, puts exact matches first and opens a single
fact with its sources. It hides links to chats the person can no longer open.

## Where it fits

```mermaid
flowchart LR
  server["apps/server<br/>member requests"] -.-> history["libs/memory/history<br/>pages and sources"]
  recall["libs/memory/recall<br/>assistant requests"] -.-> history
  history -.-> events["libs/event-store<br/>saved messages"]
  history -.-> chat["libs/conversations<br/>conversation membership"]
  history -.-> status["libs/memory/recorded-facts<br/>erased revisions"]
  history -.-> reasons["libs/protocol/memory/reads<br/>reply values"]
  history -->|reads facts and message positions| pg["PostgreSQL<br/>rebuilt read tables"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Can the person open the source message?"} -->|Yes| yesPath["Show the message link"]
  decision -->|No| noPath["Hide the message link"]
```

- Private text is returned only when the copy being read has caught up with saved changes.
- Each page contains whole facts, never part of one.
- Later pages stay tied to the first search, so changed facts or rebuilt tables require a
  fresh search.

<details>
<summary>Technical details</summary>

Read a page of saved facts or open one fact and check its sources.
A person looking for `INV-12` sees the exact identifier before a longer
prefix match such as `INV-12-001`, even if they pinned the longer one.

[Server](../../../apps/server/src/memory/README.md) checks the session and uses
[Memory access](../main/README.md) to check the selected scope. A scope holds
one person’s facts, one group’s facts or an assistant’s notes. Server then calls
this package for the Memory panel or for a permitted search during a chat.

The reader runs in Server. It compares the saved position in NATS JetStream
with the copy in PostgreSQL before returning private text. The caller supplies
both connections. The reader uses the same search terms as
[Projections](../../projections/main/README.md) and checks assistant message
ids against the [reports](../../events/conversations/reports/README.md).
[Recorded facts](../recorded-facts/README.md) identifies an
erased revision. [Memory read contracts](../../protocol/memory/reads/README.md)
name the reason Server gives when it withholds text or a source.

</details>

## What it is responsible for

- Read only from tables that have caught up with saved changes to the scope.
- Rank exact matches before prefixes and fit whole facts into each page.
- Keep later pages tied to the original search and the same set of saved changes.
- Hide a message reference when the person cannot open that message.

## Processes it handles

**A person requests the next page.** The first reply includes a signed page
reference called a cursor when more matches exist. If the facts have changed
or the tables have been rebuilt, the person must start a fresh search.

**A person opens a fact.** The reader checks each source separately.
Someone who has left a chat can still see a fact they may read, but the
reply hides the link to that chat. A member’s statement never names its author.

## How to run or test it

Run from the repository root with the [test services](README.robot.md#verification)
available.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-history
nice -n 10 npx vitest run libs/memory/history/test
nice -n 10 npm test -- apps/server/test/memory/facts apps/server/test/memory/mcp/
```

Search the signed-in member’s own facts for an invoice. Server supplies the
settings used to sign the next page reference. Check access again before
following that reference.

```ts
import { scopeAccess, scopeFor } from '@opencrane/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { listFacts } from '@opencrane/memory-history';
import { readInput } from '@opencrane/memory-history/page-request';
import type { MemoryPageSettings } from '@opencrane/memory-history/types';

export async function findInvoice(options: MemoryOptions, memberId: string,
  settings: MemoryPageSettings)
{
  const scope = scopeFor(options.silo, 'person', memberId);
  const access = await scopeAccess(options, memberId, scope);
  if (!access.canRead)
    return;
  const query = readInput.parse({ q: 'INV-12' });
  const result = await listFacts(options, memberId, scope, query, settings);
  return result.page;
}
```

## Where to read more

- [Source guide](src/README.md) describes the reader and the two source checks.
- [Implementation guide](README.robot.md) gives the limits and failure cases.
- [Memory](../README.md) describes how scope access and history work together.
- [Server routes](../../../apps/server/src/memory/routes.ts) handle the HTTP request.
