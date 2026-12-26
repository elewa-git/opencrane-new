# Member permission and removal tests

Check who may change a role or remove a member and what each person can
read when their access changes.

## What it is responsible for

Exercise the membership checks shared by HTTP requests. Keep saved role
and removal receipts available to the right person after a lost reply.

## Main files

- [HTTP access](member-guard-http.test.ts) checks the caller and the
  response when Server cannot establish membership.
- [Refusal history](member-refusals.test.ts) checks saved reasons and
  the limits on reading earlier refusals.
- [Role changes](member-roles.test.ts) check who may grant admin access
  and what an admin sees after giving it up.
- [Removal](member-removal.test.ts) checks concurrent changes, retries
  and access after rebuilding the member records.

## How it connects

The [member routes](../../../src/members/README.md) apply the
[People rules](../../../../../libs/people/main/README.md). These tests
exercise NATS, PostgreSQL and OpenFGA to compare the saved changes with
access to later requests.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/members/`.
