# Membership and access reviews

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [People and access](../../../../README.md) › [Main](../../../README.md) › [People source](../../README.md) › [Membership](../README.md) › Membership and access reviews

**Removing someone from an organisation**

Choose the person to review → **Check their access and history** → Decide whether to remove them

Before removing a colleague, an administrator needs to see their groups, grants, assistants
and routines. The review gathers these and shows whether the picture is complete. Separate
checks cover the member directory's totals for people who have joined and invitations still
open.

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

The server checks the caller, then returns the review for the administrator to use.

[Server](../../../../../../apps/server/src/members/directory/inventory-routes.ts)
checks the caller and supplies a PostgreSQL connection. [Projections](../../../../../projections/README.md)
finds related changes. People checks them through Event Store and asks
Authz about permissions. [Protocol](../../../../../protocol/people/inventory/README.md)
describes the checked reply. A missing permission receipt can keep the review
incomplete even when the last group has disappeared from the list.

### Business logic

```mermaid
flowchart TD
  decision{"Are all records and receipts current?"} -->|Yes| yesPath["Show a complete review"]
  decision -->|No| noPath["Mark the review incomplete"]
```

- A review is marked incomplete if its underlying records changed.
- A missing permission receipt can keep a review incomplete, even after the last group
  disappears from the list.
- Reviews show counts and dates while keeping chat content private.
- A directory total is reported only when the records behind it are current.

## How to run or test it

Use the [local test services](../../../README.robot.md#checks) and run from
the repository root. The [access review tests](../../../../../../apps/server/test/people/inventory/member-inventory.test.ts)
include a group removal whose permission update is still pending.

```sh
nice -n 10 npx vitest run apps/server/test/people/inventory/member-inventory.test.ts
nice -n 10 npx vitest run apps/server/test/people/inventory/member-inventory-volume.test.ts
```
