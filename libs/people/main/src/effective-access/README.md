# Effective access

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [People and access](../../../README.md) › [Main](../../README.md) › [People source](../README.md) › Effective access

**Checking access before an action**

Ask to change a group → **Recheck role and permission** → Save or refuse the change

Someone may lose a role or leave a chat while their request is still being processed.
Checking their access again before a change is saved stops an outdated permission from being
used.

## What it is responsible for

Refuse writes when membership changes and keep the original access deadline.
Find who joined when a chat began. If somebody leaves a group chat and rejoins,
their new join cannot restore the access they inherited in a side chat.

## Main files

- [member-authority.ts](member-authority.ts) checks roles, permissions and saved changes.
- [member-authority.types.ts](member-authority.types.ts) names the permissions a caller
  can request. Changing a group requires `admin`, even for the silo owner.
  [Paying group checks](../membership/paying-group.ts) use the same module for
  the caller’s deadline, silo binding and access to saved permission receipts.
- [initial-joins.ts](initial-joins.ts) gives each original participant the creation event as their join.
- [shared-admission-access.ts](shared-admission-access.ts) checks inherited access
  and direct invitations before an assistant delegates work.

## How it connects

Conversations uses the list of people present when a chat began to decide which history
someone can see. Models uses the same list to check access before an assistant delegates
work in a shared chat.

[Authz](../../../../authz/README.md) checks the required permission in OpenFGA.
A saved promotion alone cannot grant admin access while permissions catch up.

[Conversations](../../../../conversations/main/src/participation/README.md)
needs the first joins to work out what history a person can see.
[Models](../../../../models/main/src/admission/descendant-admission.ts) needs the same
joins to check access when an assistant delegates work in a shared chat.
People supplies that fact to both. This keeps Models independent of the chat
commands in Conversations, which already calls Models to check spending.

### Business logic

```mermaid
flowchart TD
  decision{"Is the required permission active?"} -->|Yes| yesPath["Continue the checks"]
  decision -->|No| noPath["Refuse the change"]
```

- A write is refused if membership changes, and the original access deadline still applies.
- A saved promotion gives no admin access until permissions catch up.
- Changing a group requires admin permission, even for the organisation's owner.
- Rejoining a group chat does not restore access inherited in a side chat.

## How to run or test it

Run the focused tests from the repository root with the
[Models test services](../../../../models/main/README.robot.md#run-and-test).

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/ownership/ownership-access.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/members/member-roles.test.ts apps/server/test/people/groups/groups.test.ts
nice -n 10 npx vitest run libs/models/main/test/shared-descendant-admission.test.ts
```
