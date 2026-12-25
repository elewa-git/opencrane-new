# Invitation and acceptance tests

Check how an owner invites someone and how the right account joins the
organisation, including when either person retries after a lost reply.

## What it is responsible for

Check access at the time of the request. Confirm that repeating the same
invitation or acceptance leaves one saved change. The invitation determines
the assistant choice before the invited person joins.

## Main files

- [Invitation access](invitation-access.test.ts) checks how the first owner
  and existing members prove they can invite someone.
- [Route checks](invitation-route-guards.test.ts) exercise the order of
  request and permission checks.
- [Invitation requests](invitations.test.ts) cover creation, renewal and
  the status of earlier commands.
- [Invitation history](issuing/README.md) checks what survives a retry or
  a change of reviewer and explains the shared Server setup.
- [Joining](member-joined.test.ts) checks the signed-in account, saved
  membership and receipt after a retry.
- [First reads](accepting/README.md) check the member’s access to People
  as soon as the invitation is accepted.

## How it connects

The [member routes](../../../src/members/README.md) use the
[invitation rules](../../../../../libs/people/main/src/membership/invitations/README.md).
The request tests use NATS for events, PostgreSQL for member records and
OpenFGA for access checks.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/invitations/`.
