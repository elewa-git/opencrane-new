# Ownership

An owner can appoint another owner or step down if another active owner remains.

## What it is responsible for

Read appointments in order and keep unconfirmed changes out of the owner list.

## Main files

- [ownership-confirmation.ts](ownership-confirmation.ts) confirms a saved appointment once.
- [ownership.ts](ownership.ts) checks the saved owner list and member records.
  Each member ID must be text and match its stream before the first owner list can be saved.
- [commands.ts](commands.ts) checks permission and saves the requested change.

## How it connects

[Server](../../../../../../apps/server/src/members/ownership-routes.ts)
checks the sign-in and sends requests to `@opencrane/people/ownership`.
The [People library](../../../README.md) checks the saved events and permissions
before asking Event Store to save a change. A second request with the same
identifier and details can recover the saved result after a lost reply.

## How to run or test it

Use the [local test services](../../../README.robot.md#checks)
and run from the repository root.

```sh
nice -n 10 npx vitest run libs/models/main/test/ownership-migration.test.ts
nice -n 10 npx vitest run apps/server/test/people/ownership/ownership.test.ts apps/server/test/people/ownership/ownership-coordination.test.ts
```
