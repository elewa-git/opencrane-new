# Membership examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [People events](../../README.md) › [Membership records](../README.md) › Membership examples

**Managing an organisation's members**

Choose a saved example → **Run the membership checks** → Compare the result

Membership history is useful only if old records still open and faulty ones are caught.
These tests try fixed examples of invitations, acceptances, role changes and teams. A
failure could mean that an earlier role has become unreadable, an invalid value is accepted
or a private invitation field is no longer protected.

## What it is responsible for

Check the values that invitations, acceptances, role changes and teams can store.
Keep role, directory and assistant choices in step with the saved examples.

## Main files

[Membership tests](membership.test.ts) use fixed examples of accepted and rejected changes.
[Record tests](records.test.ts) cover earlier roles, invalid values, private invitation
fields and the limit on completion records for a departing member.

## How it connects

The examples exercise the [validators](../src/membership.ts) directly in memory.
[Registry tests](../../../../../tests/events/contracts/test/registry.test.ts) cover complete events.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/people/membership/test` from the repository root.
