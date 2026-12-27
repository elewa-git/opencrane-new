# List pagination

## What this is

Continue a list from a signed position after checking the token belongs to this view.
When a member asks for the next page, the reader checks a signed token called
a cursor. The reader starts again if the token belongs to another view.

## Where it fits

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
import { conversationListCursor } from '@opencrane/projections-pagination';

const page = conversationListCursor(secret, identity, cursor);
const continuation = page.next(lastVisiblePosition);
```

## Where to read more

- [Source](src/README.md) explains how the caller uses a saved position.
- [Token contract](README.robot.md) lists the checks and the required order.
- [Profile list tests](../../../apps/server/test/connections/profiles/connection-profile-list.test.ts)
  check visibility and changes during a rebuild.
