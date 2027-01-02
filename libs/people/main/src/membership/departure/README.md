# Departure cleanup

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [People and access](../../../../README.md) › [Main](../../../README.md) › [People source](../../README.md) › [Membership](../README.md) › Departure cleanup

**Removing someone from an organisation**

Save the member's removal → **Revoke their personal grants** → Confirm the permission receipts

When a colleague leaves, their access ends before all their personal grants have been
cleared. Departure cleanup finds their personal assistants and removes the remaining grants
without affecting any new membership.

## What it is responsible for

Check the saved removal, find the member's personal assistants and select the
grants to revoke. If the membership changes, stop before saving another change.

## Main files

[cleanup.ts](cleanup.ts) checks the inventory, reads the affected streams and
saves changes. Each change has a stable ID so a retry can recognise an earlier
success after a lost reply.

## How it connects

The Ops worker runs this cleanup and checks permission receipts, while Computers pauses
personal computers and uses the same checks to confirm a lost one.

[Ops](../../../../../../apps/ops/src/departure-cleanup.ts) runs the job and checks
permission receipts. [Projections](../../../../../projections/README.md) supplies
the PostgreSQL index. [Event Store](../../../../../event-store/README.md) reads
the saved histories and records each change.
[Computers](../../../../../computers/lifecycle/src/departure.ts) pauses personal
computers and uses the same checks to confirm a lost computer.

### Business logic

```mermaid
flowchart TD
  decision{"Has the membership changed?"} -->|Yes| yesPath["Stop before saving more"]
  decision -->|No| noPath["Save the next cleanup change"]
```

- Cleanup begins only after the saved removal has been checked.
- If the membership changes during cleanup, work stops before another change is saved.
- A retry after a lost reply recognises changes that already succeeded.

## How to run or test it

Run from the repository root with `PG_TEST_URL`, the NATS test server and
OpenFGA available. The tests include retries, rejoining and a late computer claim.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/people/departure-cleanup.test.ts
```
