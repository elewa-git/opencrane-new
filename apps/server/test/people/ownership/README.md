# Ownership request tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [People requests in Server](../README.md) › Ownership request tests

**Transferring organisation ownership**

Owner names a successor → **Save the ownership change** → New permissions take effect

An organisation may appoint a new owner while another person is changing a role or removing
a member. These tests check who may transfer ownership, which competing change is saved and
what access follows. A failure could mean that the wrong person holds owner permissions, or
that rebuilding saved history gives a different answer from the live events.

## What it is responsible for

Exercise ownership changes and the access checks that follow them. Compare
the result of processing events as they arrive with rebuilding the same
permissions from saved history.

## Main files

- [Ownership requests](ownership.test.ts) check who may transfer ownership
  and which change is saved.
- [Access](ownership-access.test.ts) checks the permissions that apply
  while membership and role updates are still in progress.
- [Concurrent requests](ownership-coordination.test.ts) run two
  [test processes](support/README.md) against the same organisation.
- [Event order](ownership-ordering.test.ts) checks permission updates
  when an earlier ownership record arrives late.

## How it connects

The ownership rules use saved events, and the tests compare member records and permissions
before and after those events are replayed.

The [ownership rules](../../../../../libs/people/main/src/membership/ownership/README.md)
use saved events in NATS. These tests compare the member records in
PostgreSQL and permissions in OpenFGA before and after replay.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/ownership/`.
