# Membership and access reviews

An administrator can review a person's access before removing them from
the organisation. The member directory also shows how many people have
joined and how many invitations remain open.

## What it is responsible for

Verify access against saved events and permission updates. Mark a review
incomplete if the underlying records changed. Reveal counts and dates
without exposing private chat content.

## Main files

- [inventory.ts](inventory.ts) checks the person's groups, grants, assistants
  and routines and records which changes the review covers.
- [retained-content.ts](retained-content.ts) checks whether the conversation
  and computer records reflect the reviewed changes.
- [read-counts.ts](read-counts.ts) checks whether the directory totals are current.

## How it connects

[Server](../../../../../../apps/server/src/members/directory/inventory-routes.ts)
checks the caller and supplies a PostgreSQL connection. [Projections](../../../../../projections/README.md)
finds related changes. People checks them through Event Store and asks
Authz about permissions. [Protocol](../../../../../protocol/people/inventory/README.md)
describes the checked reply. A missing permission receipt can keep the review
incomplete even when the last group has disappeared from the list.

## How to run or test it

Use the [local test services](../../../README.robot.md#checks) and run from
the repository root. The [access review tests](../../../../../../apps/server/test/people/inventory/member-inventory.test.ts)
include a group removal whose permission update is still pending.

```sh
nice -n 10 npx vitest run apps/server/test/people/inventory/member-inventory.test.ts
nice -n 10 npx vitest run apps/server/test/people/inventory/member-inventory-volume.test.ts
```
