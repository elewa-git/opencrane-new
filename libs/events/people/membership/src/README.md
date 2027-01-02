# Membership checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [People events](../../README.md) › [Membership records](../README.md) › Membership checks

**Managing an organisation's members**

Request a membership change → **Check its recorded fields** → Save or replay it

A role change saved today must still make sense when the member list is rebuilt later. This
source folder defines the checks for organisation, member and team changes. New events and
earlier ones pass through the same definitions.

## What it is responsible for

Check recorded changes to an organisation, its members and its teams.
Leave access decisions and the act of saving a change to the caller.

## Main files

[Membership](membership.ts) defines one check for each kind of change.
[Records](records.ts) describes refusal and departure formats and reads earlier roles.
[Membership types](membership.types.ts) describes the saved acceptance used by readers.

## How it connects

[Fields](../../../fields/README.md) supplies shared ID, reason and name checks.
[Definitions](../../../definitions/README.md) pairs the checks with event names.
The [registry](../../../main/src/registry.ts) uses them during saves and replay.
[Ownership](../../ownership/README.md) supplies the confirmation used for earlier roles.

### Business logic

- Each kind of change has its own check, including refusals and departures.
- The caller decides who has access and carries out the save.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/people/membership/test` from the repository root.
