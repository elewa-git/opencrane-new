# Member departure review tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [People requests in Server](../README.md) › Member departure review tests

**Removing a member**

Administrator selects a member → **Review access and records** → Decide whether to remove

Before removing a member, an administrator needs a reliable picture of their access,
retained history and existing routines. These tests check that the review can tell an empty
result from missing evidence, even while recent changes are waiting to be processed. A
failure could lead an administrator to remove someone on the basis of an incomplete review.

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

People reads the member records and checks them against the event log, so the administrator
can see whether the review is complete.

[People](../../../../../libs/people/main/src/membership/inventory/README.md)
reads the member records in PostgreSQL and checks them against the event
log in NATS. The tests also apply access checks through OpenFGA.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/inventory/`.
