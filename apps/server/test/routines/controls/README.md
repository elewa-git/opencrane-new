# Changes to Routine access and approvals

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Routine requests](../README.md) › Changes to Routine access and approvals

**Managing scheduled work**

Save a Routine → **Change its owner, assistant or approval** → Settle the current run

People leave, assistants are paused and approvals expire while scheduled work is still
active. These tests check what then happens to the saved schedule and its current run. A
failure could let a new owner read old work, apply the same command twice or leave reserved
spending wrongly settled.

## What it is responsible for

Keep a command tied to the right occurrence. Recheck its authority before saving a change.
When the caller loses a reply, return the saved outcome without applying the command again.

## Main files

- [Reassignment](routine-reassign.test.ts) checks that the new owner cannot read old work.
- [Assistant pause](routine-assistant-pause.test.ts) checks the cause and time of the pause.
- [Budget evidence](routine-assistant-evidence.test.ts) checks which allocation can be stopped
  and how outstanding reservations are settled.
- [Approval expiry](routine-approval-expiry.test.ts) exercises competing decisions and retries.

## How it connects

Developers run the management commands and access restrictions against saved history, then
rebuild the database view to confirm that a reassignment still protects earlier work.

The tests use [management commands](../../../src/routines/management/README.md) and
[access restrictions](../../../src/routines/restrictions/README.md) with NATS history.
The reassignment check also rebuilds the PostgreSQL view and verifies access in OpenFGA.

## How to run or test it

Use the [Server test services](../../README.md). Set `PG_TEST_URL` to a PostgreSQL instance
where the test account can create and drop disposable databases. Run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/controls
```
