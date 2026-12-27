# List pagination

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › List pagination

**Browsing a long list**

Open a list → **Ask for the next page** → See the rows that follow

## What this is

Long conversation, account and routine lists arrive one page at a time. When a member asks
for more, a signed token called a cursor marks where they stopped. Checking that the token
belongs to the list on screen lets the next page continue from the right row.

## Where it fits

The list readers on Server pass in the token with a description of the current list, then
use the two saved positions to choose the next visible rows.

This [Projections](../README.md) library runs inside Server. The
[conversation list](../../../apps/server/src/chat/lists/README.md),
[account reader](../../tools/accounts/README.md) and
[routine readers](../../../apps/server/src/routines/reads/README.md)
supply the current list details. [Events](../../events/digest/README.md)
provides the digest used to compare those details. The token grants no access.

```mermaid
flowchart LR
  web["Web"] -->|requests another page| server["Server"]
  server -->|checks the member and list| reader["List reader"]
  reader -->|checks a token or signs a position| paging["Pagination"]
  paging -->|compares list details| digest["Events digest"]
  reader -->|selects visible rows| db["PostgreSQL"]
  server -->|returns rows and a token| web
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the token match this list?"} -->|Yes| yesPath["Continue after the last row"]
  decision -->|No| noPath["Start again at page one"]
```

- Both saved positions come back only when the token and the current list details match.
- If the token is invalid, the search has changed or the list has a newer revision, the
  member starts again from the first page.
- Holding a token grants no access, so Server still checks which rows this member may see.

## What it is responsible for

- Bind the token to the caller's description of the list.
- Return both saved positions only when the token and list still match.
- Tell the reader to start again if a token is invalid or out of date.

## Processes it handles

**A member asks for more conversations.** The reader continues after the
last visible row. It still checks which conversations this member may read.

**The underlying list changes.** A different revision or a changed search
invalidates the old position. The caller requests the first page again.

## How to run or test it

Run the [token tests](test/README.md) and [Server checks](../../../apps/server/test/README.md) from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/projections-pagination
nice -n 10 npx vitest run --maxWorkers=1 libs/projections/pagination/test
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/direct/lists.test.ts
```

Use the same secret and list details on the next request.

```ts
import { listCursor } from '@opencrane/projections-pagination';

const page = listCursor(secret, identity, cursor);
const continuation = page.next(lastVisiblePosition);
```

## Where to read more

- [Source](src/README.md) explains how the caller uses a saved position.
- [Token contract](README.robot.md) lists the checks and the required order.
- [Profile list tests](../../../apps/server/test/connections/profiles/connection-profile-list.test.ts)
  check visibility and changes during a rebuild.
