# Ownership

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [People and access](../../../../README.md) › [Main](../../../README.md) › [People source](../../README.md) › [Membership](../README.md) › Ownership

**Handing over ownership**

Appoint another owner → **Confirm the appointment** → Let the earlier owner step down

An organisation needs an active owner even when responsibilities change hands. An owner can
appoint someone else, and can step down only if another active owner remains.

## What it is responsible for

Read appointments in order and keep unconfirmed changes out of the owner list.

## Main files

- [ownership-confirmation.ts](ownership-confirmation.ts) confirms a saved appointment once.
- [ownership.ts](ownership.ts) checks the saved owner list and member records.
  Each member ID must be text and match its stream before the first owner list can be saved.
- [commands.ts](commands.ts) checks permission and saves the requested change.

## How it connects

The server checks the sign-in and sends the request to People, which checks permissions and
saved events before the change is recorded.

[Server](../../../../../../apps/server/src/members/ownership-routes.ts)
checks the sign-in and sends requests to `@opencrane/people/ownership`.
The [People library](../../../README.md) checks the saved events and permissions
before asking Event Store to save a change. A second request with the same
identifier and details can recover the saved result after a lost reply.

### Business logic

```mermaid
flowchart TD
  decision{"Will another active owner remain?"} -->|Yes| yesPath["Allow the owner to step down"]
  decision -->|No| noPath["Keep the current owner"]
```

- Appointments are read in order, and unconfirmed ones stay off the owner list.
- Each saved appointment is confirmed once.
- Repeating a request with the same identifier and details can recover the result after a
  lost reply.

## How to run or test it

Use the [local test services](../../../README.robot.md#checks)
and run from the repository root.

```sh
nice -n 10 npx vitest run libs/models/main/test/ownership-migration.test.ts
nice -n 10 npx vitest run apps/server/test/people/ownership/ownership.test.ts apps/server/test/people/ownership/ownership-coordination.test.ts
```
