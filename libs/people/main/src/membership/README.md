# Membership

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [People and access](../../../README.md) › [Main](../../README.md) › [People source](../README.md) › Membership

**Changing roles and ending membership**

Administrator requests a change → **Check the member and their access** → Save or refuse the request

An administrator may need to change a colleague's role or remove them from the organisation.
OpenCrane checks the request before saving it, and a removal needs a current review of the
person's access.

## What it is responsible for

Check and save role changes and removals. Recover the saved result when a request
is repeated, and check that a removal still applies before cleanup continues.

## Main files

- [personal-assistant-id.ts](personal-assistant-id.ts) derives the assistant ID
  from the silo and member ID for welcome, grants and computer creation.
- [roles.ts](roles.ts) checks changes between member and administrator.
- [Departure](departure/README.md) checks a saved removal and records cleanup changes.
- [removal.ts](removal.ts) uses [Protocol](../../../../protocol/people/removal/README.md)
  to check the command, reads access records, saves the removal and checks
  [cleanup progress](../models/removal-cleanup.model.ts).
- [removal-review.logic.ts](removal-review.logic.ts) checks the reviewed access and decides
  when a repeated request can return an earlier receipt.
- [guard.ts](guard.ts) defines the error returned when a member cannot use a route. It tells
  callers whether to stop, wait for access to take effect or try again later.

## How it connects

[Invitations](../../../invitations/README.md) checks saved events to match a signed-in account
to a current member. It keeps the audit history of refused invitations and joins separate from
the events that change membership. [Inventory](../../../inventory/README.md) supplies the access
review for a removal and checks the receipts for a change.

[Access](../../../access/README.md) checks group spending and refuses desktop access after a
member leaves the silo, even while earlier grants remain in OpenFGA.

The [member routes](../../../../../apps/server/src/members/README.md) check sign-in
and pass the account to People. The [audit routes](../../../../../apps/server/src/audit/README.md)
check who may see progress before returning it.

### Business logic

```mermaid
flowchart TD
  decision{"Does the saved removal still apply?"} -->|Yes| yesPath["Continue the cleanup"]
  decision -->|No| noPath["Refuse the cleanup"]
```

- Cleanup requires a saved, reviewed removal that later membership events have not replaced.
- If access changes after a review, the administrator must review it again before the removal.
- A repeated role change recovers the saved result only when it matches the original request
  from the same person.

## How to run or test it

Use the [membership checks](../../README.robot.md#checks) from the repository root.
