# Messages about people

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Protocol](../README.md) › Messages about people

**Managing people in an organisation**

Request a role change → **Recognise the saved change** → Wait for permissions to update

When someone is given a new role, the directory may show it before the permission checks
have caught up. The browser needs to tell those two stages apart. These messages cover
groups, members, owners, access reviews and removals, so each screen can show how far a
change has got.

## What it is responsible for

Describe the fields Web can use to review an appointment and recognise
the saved change. Check the position of a live directory update before
a connected reader applies it.

## Main files

[Groups](groups/README.md) checks membership lists, commands and saved changes.
[Access reviews](inventory/README.md) check recorded grants, tool details and
the changes an administrator must review before removing a member.
[Removal](removal/README.md) checks the command against the fields from that review.
[Ownership](ownership/README.md) checks owner lists, requests and receipts.
[Live updates](updates/README.md) checks subscriptions and changes for
owners and admins. [Members](members/README.md) checks account details,
the directory, invitations, roles and removal receipts.

## How it connects

The website relies on these messages before presenting a result, and the people service
checks each proposed change.

[People](../../people/README.md) checks the proposed change. The
[website](../../../apps/web/state/people/README.md) uses these contracts
before presenting a result.

### Business logic

```mermaid
flowchart TD
  decision{"Are directory and permissions both updated?"} -->|Yes| yesPath["Show the change as complete"]
  decision -->|No| noPath["Show updates still in progress"]
```

- A member's removal is checked against the details the administrator reviewed.
- A live update has its position checked before a connected reader applies it.
- Owner and administrator updates have their own subscription checks.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/people` at the root.
