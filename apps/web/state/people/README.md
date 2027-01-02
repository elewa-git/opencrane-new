# People state and requests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website state](../README.md) › People state and requests

**Managing people and access**

Find a person or group → **Review and submit a change** → Check the updated list

Changing someone's role or group affects what they can reach. A request may also succeed
before every list shows it. This part lets the People pages review access, submit a change
and keep checking the same request until its result is clear.

## What it is responsible for

- Distinguish an access refusal from a temporary read failure before reading the body.
- Wait for a newly signed-in person's access only when the server explicitly asks.
  Restart a directory search at the first page when the account may have changed.
- Check receipts separately from the current list. A missing result can still arrive.
- Stop waiting when the screen cancels its request.

## Main files

| Folder or file | Purpose |
| --- | --- |
| [Directory store](people.store.ts) | Select a tab, check a proposed name against the [group limit](../../../../libs/protocol/people/groups/README.md) and follow a new group request. |
| [Dialog focus](dialogs/README.md) | Remember which button opened a review separately from its command. |
| [Directory choices](people.types.ts) | Share read progress, tabs and notices across member, group and ownership pages. |
| [Group labels](group-wording.ts) | Check names and explain grants across the directory and detail pages. |
| [Members](members/README.md) | Review one person, change a role or confirm a departure. |
| [Search](members/search/README.md) | Read one page at a time and report invitation permission. |
| [Groups](groups/README.md) | Review local membership and follow an addition or removal. |
| [Invitations](invitations/README.md) | Request a link and follow its acceptance after sign-in. |
| [Ownership](ownership/README.md) | Review appointments and step-down requests. |
| [Shared assistants](shared-assistants/README.md) | Check the payer and permissions before creating an assistant. |

[Ownership requests](ownership/ownership-api.ts) read the current owner list and check
the [saved reply](../../../../libs/protocol/people/ownership/README.md)
to an appointment or step-down using the original command ID.
The [outcomes](ownership/ownership.types.ts) distinguish loss of read access from a
refused appointment. A receipt with the wrong event data remains unconfirmed.

## How it connects

The directory, member, group, invitation and ownership screens use these results to show
current details and recover from lost replies.

[Resource choices](../access/resource.types.ts) identify what each grant covers.

[Protocol](../../../../libs/protocol/people/members/README.robot.md#member-reads) checks
the public replies. [Server](../../../server/src/members/README.md) decides
what the caller may see or change. When the page closes, its cancellation
signal stops any [wait for another read](../connection/reads/read-retry.ts).
Both the member and tool pages use the [same types](members/members.types.ts) to
show where access came from and whether the service could check it.
Member and group details share five [read states](../connection/reads/read-state.types.ts). A missing
record has its own message so the page can distinguish it from a failed check.
The [shared assistant page](../../src/app/features/people/shared-assistants/README.md) also uses the group
lookup to identify the owner and paying group. A failed refresh keeps a draft.
A refusal from any read clears the group and assistant choices, even if
another list returned malformed rows.

### Business logic

```mermaid
flowchart TD
  decision{"Was a failed read refused?"} -->|Yes| yesPath["Clear protected details"]
  decision -->|No| noPath["Treat it as temporary"]
```

- A temporary failure is handled separately from a refusal, which clears protected details.
- A newly signed-in person waits for access only when the server asks for it.
- Closing a group search leaves an outstanding group change in progress.

<details>
<summary>Technical details</summary>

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

</details>

## How to run or test it

The [invitation request tests](invitations/invite.store.spec.ts) check malformed replies
and that an uncertain command can only be read again using the same id.

The [invitation acceptance tests](invitations/accept/invitation-join.store.spec.ts) distinguish a lost reply
from a refusal. They check that a failed request cannot open the workspace
even if its reply says the person joined.

The [directory tests](people.store.spec.ts) check independent visits,
invitation cancellation and loss of access while editing a draft.
The [member request tests](members/members-api.spec.ts) distinguish permission loss
and incomplete replies from conflicts. A lost removal reply can still mean
that the command was saved.

The [member store tests](members/member-detail.store.spec.ts) check that visits are independent,
that a screen only sees read-only signals and that leaving the page cancels
outstanding reads and pending focus changes.

The [group store tests](groups/group-detail.store.spec.ts) cover search cancellation
and an access refusal while a removal review is open.

The [member search results](members/search/member-search.types.ts) distinguish a failed
read from a new account waiting for access. Only a checked reply with status
425 and the expected reason starts another attempt.

Run the [member search tests](members/search/member-search-api.spec.ts) and
[group tests](groups/requests/groups-api.spec.ts) with the People screens from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='../state/people/**/*.spec.ts' --include='src/app/features/people/**/*.spec.ts'
```
