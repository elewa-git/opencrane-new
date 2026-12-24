# People events

A member can join an organisation, change role and work in several teams.
These records describe the changes that other services need to replay.

## What it is responsible for

Check the saved fields for each change. Keep the decision about who may make
the change in [People](../../people/main/README.md).

## Main files

[Membership](membership/README.md) checks the organisation name, invitations,
role changes, removals and team membership.

## How it connects

The [registry](../main/src/identity-events.ts) links each event name to the
check for its data. [Projections](../../projections/main/src/members.ts) reads
the saved changes to rebuild the list of members.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/people/membership/test` at the repository root.
