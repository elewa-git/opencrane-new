# Lost access and expired approvals

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Routines in Server](../README.md) › Lost access and expired approvals

**Keeping routines within their permissions**

Access or approval ends → **Check the saved cause** → Pause or stop the routine

A routine can outlive the access it depends on, for example when its owner leaves or an
approval expires. This step confirms the saved cause before pausing the routine or
requesting a stop. Interrupting the Computer and closing the budget may still follow.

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

Tools owns the approval status, and the event store keeps the link between each decision and
its cause.

[Tools](../../../../../libs/tools/README.md) owns approval status.
The [event store](../../../../../libs/event-store/README.md) preserves the
link between a decision and the request that caused it. A run may still
need its Computer interrupted and its budget closed after a stop.

### Business logic

```mermaid
flowchart TD
  decision{"Saved cause confirmed?"} -->|Yes| yesPath["Record the pause or stop"]
  decision -->|No| noPath["Leave the routine unchanged"]
```

- Company tool access is checked after a Computer wakes, and the credential is checked again
  before use.
- Owner removal or assistant deactivation can pause a routine once the affected run is
  identified.

## How to run or test it

Use the [Server test services](../../../test/README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/company/routine-company-preflight.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/delivery/routine-approval-expiry-stop.test.ts
```
