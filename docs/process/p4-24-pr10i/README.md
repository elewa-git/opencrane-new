# Routine scheduler delivery gate

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Routine scheduler delivery gate

**Running a scheduled routine**

Read the deployment setting → **Check that delivery is connected** → Allow or refuse the due scan

A scheduler should never claim a due task when it has no safe way to deliver it. This record
describes a deployment setting that guards the routines worker and is off by default. The
worker does not start runs, and production delivery and live calls remained to be built.

The background worker checks the setting at start-up, before it begins updating its read
tables.

## What this is

The routines worker now checks one deployment setting before it starts updating
read tables. The setting defaults off. An enabled worker refuses startup until
checked delivery is connected. It does not start runs.

## Where it fits

The background worker reads saved routine records. The server holds the checked
sender that can deliver a private turn to an assistant computer.

```mermaid
flowchart LR
  apps["apps<br/>applications"] --> ops["apps/ops<br/>background workers"]
  apps --> server["apps/server<br/>back end"]
  ops --> store["NATS<br/>saved events"]
  server --> store
  server --> computer["apps/computer<br/>assistant computer"]
```

## What it is responsible for

- Leaves disabled and replay workers without any due claim or call.
- Refuses an enabled scan before claiming a slot when delivery is missing.
- Passes a confirmed due occurrence to the existing checked callback when supplied.

## Processes it handles

An enabled call uses the existing routine leader's database lock and waits for
delivery before reporting progress. Production registration and live calls remain
to be built.

## How to run or test it

Use a disposable PostgreSQL database in `PG_TEST_URL`, then run
`nice -n 10 npx vitest run apps/ops/test/routine-dispatch.test.ts --maxWorkers=1`.
The test starts the worker with the setting absent, off, on and invalid.

## Where to read more

[Contracts and checks](README.robot.md) record the limits of this part.
