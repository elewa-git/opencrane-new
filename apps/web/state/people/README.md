# People state and requests

The [People pages](../../src/app/features/people/README.md) use these functions
to read the directory, review access and submit changes. A request can succeed
before every list reflects it, so the browser keeps checking the same command.

Each [member detail page](../../src/app/features/people/members/README.md)
has its own store. It holds the current member, their separate access check,
role changes and departure reviews. Read-only signals let the screen follow
these values without deciding which reply should replace them.

## What it is responsible for

- Distinguish an access refusal from a temporary read failure before reading the body.
- Wait for a newly signed-in person's access only when the server explicitly asks.
  Restart a directory search at the first page when the account may have changed.
- Check receipts separately from the current list. A missing result can still arrive.
- Stop waiting when the screen cancels its request.

## Main files

| File | Purpose |
| --- | --- |
| [member-search-api.ts](member-search-api.ts) | Search one page of members and retry reads during account setup. |
| [member-detail.store.ts](member-detail.store.ts) | Coordinate one person's details, role and removal without overlapping changes. |
| [members-api.ts](members-api.ts) | Read a person's details and access, review departures, change a role or remove the person. |
| [groups-api.ts](groups-api.ts) | Read groups, submit local changes and wait for membership and permissions to catch up. |

## How it connects

[Protocol](../../../../libs/protocol/main/README.robot.md#member-reads) checks
the public replies. [Server](../../../server/src/members/README.md) decides
what the caller may see or change. When the page closes, its cancellation
signal stops any [wait for another read](../../src/app/core/read-retry.ts).
The [shared assistant page](../../src/app/people/README.md) also uses the group
lookup to identify the owner and paying group.

## How to run or test it

The [store tests](member-detail.store.spec.ts) check that visits are independent,
that a screen only sees read-only signals and that leaving the page cancels
outstanding reads and pending focus changes.

Run the [member search tests](member-search-api.spec.ts) and
[group tests](groups-api.spec.ts) with the People screens from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='../state/people/*.spec.ts' --include='src/app/features/people/**/*.spec.ts'
```
