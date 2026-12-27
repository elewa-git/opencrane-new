# Effective access

A person's membership or place in a chat can change before a command completes.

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

[Authz](../../../../authz/README.md) checks the required permission in OpenFGA.
A saved promotion alone cannot grant admin access while permissions catch up.

[Conversations](../../../../conversations/main/src/participation/README.md)
needs the first joins to work out what history a person can see.
[Models](../../../../models/main/src/admission/descendant-admission.ts) needs the same
joins to check access when an assistant delegates work in a shared chat.
People supplies that fact to both. This keeps Models independent of the chat
commands in Conversations, which already calls Models to check spending.

## How to run or test it

Run the focused tests from the repository root with the
[Models test services](../../../../models/main/README.robot.md#run-and-test).

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/ownership/ownership-access.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/members/member-roles.test.ts apps/server/test/people/groups/groups.test.ts
nice -n 10 npx vitest run libs/models/main/test/shared-descendant-admission.test.ts
```
