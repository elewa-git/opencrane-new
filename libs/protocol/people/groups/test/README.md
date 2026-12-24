# Group message examples

Keep private access out of group rows and extra commands out of membership changes.

## What it is responsible for

Accept additional fields on replies while rejecting extra fields on a change.

## Main files

[Group examples](groups.test.ts) cover directory rows, creation, additions and removals.

## How it connects

Vitest passes each example to the [group checks](../src/groups.ts).
No account, identity provider or event store is required.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/people/groups/test` at the root.
