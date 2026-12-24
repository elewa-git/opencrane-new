# Invitation history and test server

Check which invitation changes an administrator can trace after a retry,
a change of role or a rebuild of the organisation's history.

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

The [invitation request tests](../invitations.test.ts) use the same
fixture. Each suite starts its own PostgreSQL and OpenFGA fixtures.
The [membership handlers](../../../../src/members/README.md) use the
event log and the current access rules when explaining past changes.

## How to run or test it

With the [Server test services](../../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/invitations/issuing/`.
