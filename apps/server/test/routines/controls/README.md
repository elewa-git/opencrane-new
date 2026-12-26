# Changes to Routine access and approvals

Check what happens to a saved schedule and its current run when a member, an assistant
or an approval is no longer available.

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

The tests use [management commands](../../../src/routines/management/README.md) and
[access restrictions](../../../src/routines/restrictions/README.md) with NATS history.
The reassignment check also rebuilds the PostgreSQL view and verifies access in OpenFGA.

## How to run or test it

Use the [Server test services](../../README.md). Set `PG_TEST_URL` to a PostgreSQL instance
where the test account can create and drop disposable databases. Run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/controls
```
