# People state and requests

The [People pages](../../src/app/features/people/README.md) use these functions
to read the directory, review access and submit changes. A request can succeed
before every list reflects it, so the browser keeps checking the same command.

A [directory](../../src/app/features/people/directory/README.md) keeps its
selected tab and any pending group creation for the whole visit. Each visit
to the Members tab starts a new search. An uncertain invitation survives
the switch to Invitations so its status can be checked without a second save.

Each [member detail page](../../src/app/features/people/members/README.md)
has its own store. It holds the current member, their separate access check,
role changes and departure reviews. Read-only signals let the screen follow
these values without deciding which reply should replace them.

A [group page](../../src/app/features/people/groups/README.md) creates its own
store for additions and removals. Its search panel has a shorter lifetime.
Closing search cancels delayed queries without losing the group command.

## What it is responsible for

- Distinguish an access refusal from a temporary read failure before reading the body.
- Wait for a newly signed-in person's access only when the server explicitly asks.
  Restart a directory search at the first page when the account may have changed.
- Check receipts separately from the current list. A missing result can still arrive.
- Stop waiting when the screen cancels its request.

## Main files

| File | Purpose |
| --- | --- |
| [ownership.store.ts](ownership.store.ts) | Review an appointment or step-down and check the pending command against the owner list. |
| [shared-assistant-admin.types.ts](shared-assistant-admin.types.ts) | Keep the draft separate from the saved result. |
| [shared-assistant-choices.ts](shared-assistant-choices.ts) | Check all four reads for lost access before showing assistant choices. |
| [shared-assistant-admin.store.ts](shared-assistant-admin.store.ts) | Check choices, hold a group assistant draft and recover the original creation result. |
| [people.store.ts](people.store.ts) | Select a tab, filter groups and follow a new group request. |
| [members.store.ts](members.store.ts) | Keep the latest search and the invitation permission returned with it. |
| [invitation-join.types.ts](invitation-join.types.ts) | Keep invitation steps and guidance for refusals consistent with the form. |
| [invitation-join.store.ts](invitation-join.store.ts) | Check sign-in, accept an invitation and open the next page. |
| [invite.types.ts](invite.types.ts) | Keep the checked invitation fields and the steps shown in the drawer together. |
| [invite.store.ts](invite.store.ts) | Check the address, request a link and recover the original invitation. |
| [member-search-api.ts](member-search-api.ts) | Search one page of members and retry reads during account setup. |
| [member-detail.store.ts](member-detail.store.ts) | Coordinate one person's details, role and removal without overlapping changes. |
| [members.types.ts](members.types.ts) | Keep a restricted header separate from details and access checks. |
| [members-api.ts](members-api.ts) | Read a person's details and access, review departures, change a role or remove the person. |
| [group-detail.store.ts](group-detail.store.ts) | Follow one membership change through confirmation and a fresh read. |
| [group-search.store.ts](group-search.store.ts) | Wait for typing to pause and combine pages of distinct results. |
| [group-wording.ts](group-wording.ts) | Check group names, choose group IDs and format labels for the directory and detail pages. |
| [groups.types.ts](groups.types.ts) | Match each membership action to its Protocol request and receipt. |
| [groups-api.ts](groups-api.ts) | Read groups, submit local changes and wait for membership and permissions to catch up. |

[Ownership requests](ownership-api.ts) read the current owner list and check
the [saved reply](../../../../libs/protocol/people/ownership/README.md)
to an appointment or step-down using the original command ID.
The [outcomes](ownership.types.ts) distinguish loss of read access from a
refused appointment. A receipt with the wrong event data remains unconfirmed.

## How it connects

[Protocol](../../../../libs/protocol/main/README.robot.md#member-reads) checks
the public replies. [Server](../../../server/src/members/README.md) decides
what the caller may see or change. When the page closes, its cancellation
signal stops any [wait for another read](../connection/read-retry.ts).
Both the member and tool pages use the [same types](members.types.ts) to
show where access came from and whether the service could check it.
Member and group details also share the same five read states. A missing
record has its own message so the page can distinguish it from a failed check.
The [shared assistant page](../../src/app/features/people/shared-assistants/README.md) also uses the group
lookup to identify the owner and paying group. A failed refresh keeps a draft.
A refusal from any read clears the group and assistant choices, even if
another list returned malformed rows.

## How to run or test it

The [invitation request tests](invite.store.spec.ts) check malformed replies
and that an uncertain command can only be read again using the same id.

The [invitation acceptance tests](invitation-join.store.spec.ts) distinguish a lost reply
from a refusal. They check that a failed request cannot open the workspace
even if its reply says the person joined.

The [directory tests](people.store.spec.ts) check independent visits,
invitation cancellation and loss of access while editing a draft.
The [member request tests](members-api.spec.ts) distinguish permission loss
and incomplete replies from conflicts. A lost removal reply can still mean
that the command was saved.

The [member store tests](member-detail.store.spec.ts) check that visits are independent,
that a screen only sees read-only signals and that leaving the page cancels
outstanding reads and pending focus changes.

The [group store tests](group-detail.store.spec.ts) cover search cancellation
and an access refusal while a removal review is open.

The [member search results](member-search.types.ts) distinguish a failed
read from a new account waiting for access. Only a checked reply with status
425 and the expected reason starts another attempt.

Run the [member search tests](member-search-api.spec.ts) and
[group tests](groups-api.spec.ts) with the People screens from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='../state/people/*.spec.ts' --include='src/app/features/people/**/*.spec.ts'
```
