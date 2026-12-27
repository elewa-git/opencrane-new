# Member request and reply checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about people](../../README.md) › [Member accounts and directory](../README.md) › Member request and reply checks

**Managing member accounts**

Request a member's details → **Check the matching reply** → Show details or receipt

The browser and the server need to agree on what an account, an invitation or a role change
contains. These files give both sides the same set of fields. Each kind of reply is checked
separately, so seeing limited details never grants the power to change them.

## What it is responsible for

Check the public profile, directory, invitation replies, role changes and removal receipts.

## Main files

[Members](members.ts) checks each reply separately so that a restricted header
cannot give a viewer permission to change a role or remove a member.
[Reply types](members.types.ts) describe the account fields and the receipt confirming removal.

## How it connects

The website and server use these checks for profiles, directory pages, invitations, role
changes and removals.

[Membership events](../../../../events/people/membership/README.md) supply role and group values.
[Live updates](../../updates/README.md) describe each member's status.
[Onboarding](../../../agents/onboarding/README.md) supplies the steps for a new account.
[Saved receipts](../../../record/receipts/README.md) confirm an invitation.

### Business logic

- A restricted view of a member gives no permission to change their role or remove them.
- A removal is confirmed by its receipt, and an invitation by its saved receipt.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-people-members` at the root.
