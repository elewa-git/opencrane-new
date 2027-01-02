# People events

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › People events

**Managing an organisation's members**

A member's role changes → **Check the saved change** → Rebuild the member list

Someone may join an organisation, change role and work in several teams. Other services need
a dependable history of those changes to show who belongs where. These records describe each
change, from an invitation to an owner stepping down.

## What it is responsible for

Check the saved fields for each change. Keep the decision about who may make
the change in [People](../../people/main/README.md).

## Main files

[Membership](membership/README.md) checks the organisation name, invitations,
role changes, removals and team membership.
[Ownership](ownership/README.md) checks the first list of owners, new appointments,
confirmations and owners stepping down.

## How it connects

The [registry](../main/src/registry.ts) combines the ownership records with
[membership records](membership/src/records.ts). [Projections](../../projections/people/members/src/members.ts) reads
the saved changes to rebuild the list of members.

### Business logic

- People decides who may make a change, while these checks cover only the saved fields.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/people/membership/test` at the repository root.
