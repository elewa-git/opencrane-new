# Membership

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [People and access](../../../README.md) › [Main](../../README.md) › [People source](../README.md) › Membership

**Managing membership of an organisation**

Sign in to an account → **Match it to a current member** → Open or refuse the request

A signed-in account may belong to a current member, a former member or nobody in the
organisation. OpenCrane must find the right match before allowing a request, and check
whether a saved membership change has taken effect.

## What it is responsible for

Check saved events before accepting an account match. Keep the audit history
of refused requests separate from the events that change membership.

## Main files

- [Groups](groups/README.md) handles group creation and membership changes.
- [paying-group.ts](paying-group.ts) checks group spending and refuses desktop access
  after a member leaves the silo, even while earlier grants remain in OpenFGA.
- [Ownership](ownership/README.md) checks owner appointments and confirmations.
- [admission.ts](admission.ts) finds current accounts and selects fresh member IDs.
- [personal-assistant-id.ts](personal-assistant-id.ts) derives the assistant ID
  from the silo and member ID for welcome, grants and computer creation.
- [Invitations](invitations/README.md) checks the inviter and records invitations and joins.
- [Inventory](inventory/README.md) checks access, retained history and directory totals.
- [roles.ts](roles.ts) checks changes between member and administrator.
- [Departure](departure/README.md) checks a saved removal and records cleanup changes.
- [removal.ts](removal.ts) uses [Protocol](../../../../protocol/people/removal/README.md)
  to check the command, verifies the review before removal and checks cleanup progress.
- [guard.ts](guard.ts) defines the error returned when a member cannot use a route.
- [refusals.ts](refusals.ts) records refused invitations and joins.
- [membership-progress.ts](membership-progress.ts) checks the receipts for a change.

## How it connects

The server passes the signed-in account to these checks and uses the answer to allow or
refuse the request.

The [member routes](../../../../../apps/server/src/members/README.md) check sign-in
and pass the account to People. The [audit routes](../../../../../apps/server/src/audit/README.md)
check who may see progress before returning it.

### Business logic

```mermaid
flowchart TD
  decision{"Do saved events confirm the member?"} -->|Yes| yesPath["Accept the match"]
  decision -->|No| noPath["Refuse the match"]
```

- Saved events must confirm an account match before it is accepted.
- Refused invitations and joins are kept apart from the events that change membership.
- Someone who has left the organisation is refused desktop access, even while earlier grants
  remain.

## How to run or test it

Use the [membership checks](../../README.robot.md#checks) from the repository root.
