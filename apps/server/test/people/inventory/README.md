# Member departure review tests

Check the information an administrator can rely on before removing a
member. The review must tell an empty result from missing evidence.

## What it is responsible for

Exercise the review while saved changes are waiting to reach the member
records. A review must stay bounded even when unrelated history is long.

## Main files

- [Tool requests](explanation.types.ts) separate the caller's identity
  from the member and assistant whose permissions are checked.

- [Inventory](member-inventory.test.ts) checks current access, retained
  history and incomplete results.
- [The long history case](member-inventory-volume.test.ts) checks a review while
  more than ten thousand unrelated events are waiting to be processed.
- [The routine check](member-routine-presence.test.ts) checks how an
  existing routine affects removal before and after replay.

## How it connects

[People](../../../../../libs/people/main/src/membership/inventory/README.md)
reads the member records in PostgreSQL and checks them against the event
log in NATS. The tests also apply access checks through OpenFGA.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/inventory/`.
