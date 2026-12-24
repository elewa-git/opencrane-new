# Messages about people

The directory can display roles and appointments while the service that
checks permissions catches up. The browser needs to distinguish those steps.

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
owners and admins. [Member details](../main/src/members.ts) covers the wider directory, invitations
and changes to a member's role.

## How it connects

[People](../../people/README.md) checks the proposed change. The
[website](../../../apps/web/state/people/README.md) uses these contracts
before presenting a result.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/people` at the root.
