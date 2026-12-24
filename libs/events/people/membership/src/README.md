# Membership checks

The same fields must work when a new event is written and when earlier events are read.

## What it is responsible for

Check recorded changes to an organisation, its members and its teams.
Leave access decisions and the act of saving a change to the caller.

## Main files

[Membership](membership.ts) defines one check for each kind of change.
[Membership types](membership.types.ts) describes the saved acceptance used by readers.

## How it connects

[Fields](../../../fields/README.md) supplies shared ID, reason and name checks.
The [registry](../../../main/src/identity-events.ts) attaches the checks to event names.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/people/membership/test` from the repository root.
