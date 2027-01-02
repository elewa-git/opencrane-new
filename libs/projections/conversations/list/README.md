# Conversation list reader

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Conversation projections](../README.md) › Conversation list reader

**Finding a conversation**

Join a conversation → **Find possible matches** → Show the permitted page

## What this is

A member looking for an earlier chat should see the conversations they can read, with the
latest activity first. This reader gathers possible matches and notices when the visible
list has changed. Hidden chats must leave no clues in the results.

## Where it fits

The server asks for possible matches, checks access to each one and returns the permitted
rows so the reader can calculate a revision for the visible list.

This reader belongs to [Conversation projections](../README.md).
The [conversation worker](../feed/src/conversation-projection.infra.ts) records participation,
activity and preferences in PostgreSQL. The reader selects possible matches.
[Server](../../../../apps/server/src/chat/lists/README.md) checks current access
before searching titles or signing a cursor, the token for the next page.

```mermaid
flowchart LR
  worker["Ops worker"] -->|records joins and activity| db["PostgreSQL"]
  server["Server"] -->|member and installation| reader["Conversation list reader"]
  db -->|current joins| reader
  reader -->|possible matches| server
  server -->|checks participation| access["Conversation access"]
  server -->|authorised matches| reader
  reader -->|visible revision| server
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the visible list unchanged?"} -->|Yes| yesPath["Continue to the next page"]
  decision -->|No| noPath["Treat the old page as outdated"]
```

- One read covers at most 100 current joins, starting with the newest activity.
- Possible matches stay inside the server until access is checked, and only permitted titles
  are searched.
- The reader stops if its scan cannot prove that a page is complete.
- A change to visible activity or archive settings can make an earlier page out of date,
  while a change to the read marker has no effect.
- The server checks the list revision again before issuing the token for another page.

## What it is responsible for

- Read at most 100 current joins, newest activity first.
- Check the original creation fields and include the member's join time.
- Sort visible conversations and the welcome entry. Stop if the scan
  cannot prove a complete page.
- Build a list revision for the authorised conversations Server supplies.
  Include activity and archive positions. Ignore changes to the read marker.

## Processes it handles

**A member searches chats.** The reader returns possible matches. Server
checks which conversations the member may read and searches only visible titles.

**A member opens the next page.** A change to the visible order or an
archive setting can make the earlier page out of date. Server checks
the revision again before returning the next cursor.

## How to run or test it

From the repository root, run the [Server list cases](../../../../apps/server/test/conversations/direct/lists.test.ts).
They use the [Server test services](../../../../apps/server/README.md).
The [reader tests](test/README.md) need a local NATS test server and
a disposable PostgreSQL server whose `PG_TEST_URL` permits creating a database.

```sh
nice -n 10 npm run typecheck -w @opencrane/projections-conversations-list
nice -n 10 npx vitest run --maxWorkers=1 libs/projections/conversations/list/test
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/direct/lists.test.ts
```

Use the reader for an internal access check. Never send the candidates directly to Web.

```ts
import type { Query } from '@opencrane/projections/db';
import { conversationListCandidates } from '@opencrane/projections-conversations-list';

async function findPossibleChats(db: Query, silo: string, memberId: string)
{
  return conversationListCandidates(db, silo, memberId);
}
```

## Where to read more

- [Source](src/README.md) describes the two reads.
- [Storage and access](README.robot.md) describes ordering, limits and validation.
- [Conversation history](../../../conversations/main/README.md) explains participation checks.
