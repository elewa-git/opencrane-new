# Membership examples

These tests keep earlier records readable while checking that invalid records fail.

## What it is responsible for

Check the values that invitations, acceptances, role changes and teams can store.
Keep role, directory and assistant choices in step with the saved examples.

## Main files

[Membership tests](membership.test.ts) use fixed examples of accepted and rejected changes.
[Record tests](records.test.ts) cover earlier roles, invalid values, private invitation
fields and the limit on completion records for a departing member.

## How it connects

The examples exercise the [validators](../src/membership.ts) directly in memory.
[Registry tests](../../../main/test/registry.test.ts) cover complete events.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/people/membership/test` from the repository root.
