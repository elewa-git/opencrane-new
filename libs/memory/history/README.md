# Memory history

## What this is

Read a page of saved facts or open one fact and check its sources.
A person looking for `INV-12` sees the exact identifier before a longer
prefix match such as `INV-12-001`, even if they pinned the longer one.

## Where it fits

[Server](../../../apps/server/src/memory/README.md) checks the session and uses
[Memory access](../main/README.md) to check the selected scope. A scope holds
one person’s facts, one group’s facts or an assistant’s notes. Server then calls
this package for the Memory panel or for a permitted search during a chat.

The reader runs in Server. It compares the saved position in NATS JetStream
with the copy in PostgreSQL before returning private text. The caller supplies
both connections.

```mermaid
flowchart LR
  server["Server"] -->|checks the scope| access["Memory access"]
  server -->|requests a page or fact| history["Memory history"]
  history -->|checks saved positions and messages| events["Event Store"]
  events --> nats["NATS JetStream"]
  history -->|reads facts and message positions| pg["PostgreSQL"]
  history -->|checks conversation membership| chat["Conversations"]
```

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
nice -n 10 npm test -- apps/server/test/memory.test.ts apps/server/test/memory-mcp.test.ts
```

## Where to read more

- [Source guide](src/README.md) describes the reader and the two source checks.
- [Implementation guide](README.robot.md) gives the limits and failure cases.
- [Memory](../README.md) describes how scope access and history work together.
- [Server routes](../../../apps/server/src/memory/routes.ts) handle the HTTP request.
