# First reads after joining

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [People requests in Server](../../README.md) › [Invitation and acceptance tests](../README.md) › First reads after joining

**Joining an organisation**

Person accepts an invitation → **Open People for the first time** → Read permitted member details

Someone who has just joined may open People before the directory and permission service have
caught up. These tests check that new members can read their own entry and that only the
right roles can see information about others. A failure could leave a new member unable to
find themselves, or reveal other people's details to the wrong role.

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

The joining tests share this setup, and the first reads show which member records Server
used when deciding access.

The [joining tests](../member-joined.test.ts) use the same setup. Each
suite runs with PostgreSQL and the [member routes](../../../../src/members/README.md).
The first reads also exercise OpenFGA, which applies the saved permissions.

## How to run or test it

With the [Server test services](../../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/invitations/accepting/`.
