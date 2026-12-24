# Ownership request tests

Check how an organisation appoints an owner and what happens when
someone changes a role or removes a member at the same time.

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

The [ownership rules](../../../../../libs/people/main/src/membership/ownership/README.md)
use saved events in NATS. These tests compare the member records in
PostgreSQL and permissions in OpenFGA before and after replay.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/ownership/`.
