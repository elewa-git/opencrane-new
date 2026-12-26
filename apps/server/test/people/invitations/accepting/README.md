# First reads after joining

Check what a new member can see in People before the directory and the
permission service have both caught up with the saved acceptance.

## What it is responsible for

Confirm that the member can read their own entry and that only the right
roles can see information about other members. Retest these decisions when
an invitation has expired or access has changed.

## Main files

- [Acceptance setup](acceptance-server.ts) starts a fresh NATS store,
  prepares the inviter and sends requests signed by the test account.
- [Acceptance inputs](acceptance.types.ts) take the command fields from
  the join route and the invitation fields from the event catalogue.
- [First reads](first-member-reads.test.ts) check the HTTP replies and
  which member records the Server reads to decide access.

## How it connects

The [joining tests](../member-joined.test.ts) use the same setup. Each
suite runs with PostgreSQL and the [member routes](../../../../src/members/README.md).
The first reads also exercise OpenFGA, which applies the saved permissions.

## How to run or test it

With the [Server test services](../../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/invitations/accepting/`.
