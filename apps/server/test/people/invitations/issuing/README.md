# Invitation history and test server

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [People requests in Server](../../README.md) › [Invitation and acceptance tests](../README.md) › Invitation history and test server

**Joining an organisation**

Owner issues an invitation → **Retry or change reviewer** → Administrator traces the history

An administrator may need to explain what happened to an invitation after a retry, a change
of role or a rebuild of the organisation's history. These tests compare what the caller can
see with the invitation and refusal events that were saved. A failure could mean that part
of the history is missing, or that someone sees past changes their current role does not
allow.

## What it is responsible for

Keep invitation requests and their audit checks on the same setup.
A test may move its clock forward or replace its Server while retaining
the records from the earlier request.

## Main files

- [The Server fixture](invitation-server.ts) opens a fresh event store for
  each case, prepares membership, signs requests and closes the test services.
- [History checks](invitation-history.test.ts) compare the caller's visible
  result with the invitation and refusal events saved during the request.

## How it connects

The invitation request tests share this Server setup, which can move the clock forward or
replace Server while keeping the earlier records.

The [invitation request tests](../invitations.test.ts) use the same
fixture. Each suite starts its own PostgreSQL and OpenFGA fixtures.
The [membership handlers](../../../../src/members/README.md) use the
event log and the current access rules when explaining past changes.

## How to run or test it

With the [Server test services](../../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/invitations/issuing/`.
