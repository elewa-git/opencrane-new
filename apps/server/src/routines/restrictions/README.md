# Lost access and expired approvals

Check why a routine may no longer continue.

## What it is responsible for

Verify the saved cause before recording a pause or requesting a stop. Recording
an expired approval and stopping its run are separate commands. A refusal or a
retry must still refer to the same occurrence.

## Main files

- [Company access](routine-company-preflight.ts) checks the tool, account and grants
  after a Computer wakes. It rechecks the credential before use.
- [Owner removal](routine-access-pause.ts) and [assistant deactivation](routine-assistant-pause.ts)
  identify the affected run before pausing the routine.
- [Approval expiry](routine-approval-expiry.ts) checks a fixed view of the log
  before saving an expiry on the approval stream.
- [Approval stop](routine-approval-stop.ts) checks the expiry or denial before
  requesting a stop on the routine stream.

## How it connects

[Tools](../../../../../libs/tools/README.md) owns approval status.
The [event store](../../../../../libs/event-store/README.md) preserves the
link between a decision and the request that caused it. A run may still
need its Computer interrupted and its budget closed after a stop.

## How to run or test it

Use the [Server test services](../../../test/README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/company/routine-company-preflight.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/delivery/routine-approval-expiry-stop.test.ts
```
