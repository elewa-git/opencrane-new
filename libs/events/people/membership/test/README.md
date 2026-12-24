# Membership examples

These tests keep earlier records readable while checking that invalid records fail.

## What it is responsible for

Check the values that invitations, role changes, removals and teams can store.

## Main files

[Membership tests](membership.test.ts) use fixed examples of accepted and rejected changes.

## How it connects

The examples exercise the [validators](../src/membership.ts) directly in memory.
[Registry tests](../../../main/test/registry.test.ts) cover complete events.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/people/membership/test` from the repository root.
