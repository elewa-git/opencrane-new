# Departure cleanup

When a member leaves, their access ends before every personal grant has been
removed. A later job must finish that work without affecting a new membership.

## What it is responsible for

Check the saved removal, find the member's personal assistants and select the
grants to revoke. If the membership changes, stop before saving another change.

## Main files

[cleanup.ts](cleanup.ts) checks the inventory, reads the affected streams and
saves changes. Each change has a stable ID so a retry can recognise an earlier
success after a lost reply.

## How it connects

[Ops](../../../../../../apps/ops/src/departure-cleanup.ts) runs the job and checks
permission receipts. [Projections](../../../../../projections/README.md) supplies
the PostgreSQL index. [Event Store](../../../../../event-store/README.md) reads
the saved histories and records each change.
[Computers](../../../../../computers/lifecycle/src/departure.ts) pauses personal
computers and uses the same checks to confirm a lost computer.

## How to run or test it

Run from the repository root with `PG_TEST_URL`, the NATS test server and
OpenFGA available. The tests include retries, rejoining and a late computer claim.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/people/departure-cleanup.test.ts
```
