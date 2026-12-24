# Member request and reply checks

Give the browser and Server one set of fields for accounts and membership changes.

## What it is responsible for

Check the public profile, directory, invitation replies, role changes and removal receipts.

## Main files

[Members](members.ts) checks each reply separately so that a restricted header
cannot give a viewer permission to change a role or remove a member.
[Reply types](members.types.ts) describe the account fields and the receipt confirming removal.

## How it connects

[Membership events](../../../../events/people/membership/README.md) supply role and group values.
[Live updates](../../updates/README.md) describe each member's status.
[Onboarding](../../../agents/onboarding/README.md) supplies the steps for a new account.
[Saved receipts](../../../record/receipts/README.md) confirm an invitation.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-people-members` at the root.
