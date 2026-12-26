# Owner and administrator commands

Trace a request to pause or retire a routine, transfer ownership or stop a run.

## What it is responsible for

Check who can make the change and which routine revisions they saw. A retry
can reuse a saved receipt only when the original request matches. Each command
records the change separately from any work needed to stop an active run.

## Main files

- [Owner pause](routine-pause.ts) and [administrator pause](routine-admin-pause.ts)
  record who requested the pause.
- [Reassignment](routine-reassign.ts) checks the new owner’s access to the
  assistant and paying group before transferring a paused routine.
- [Retirement](routine-retire.ts) ends the routine at its owner’s request.
- [Stop](routine-stop.ts) targets one active run.

## How it connects

[Authorisation](../../../../../libs/authz/README.md) checks the member’s rights.
The [event store](../../../../../libs/event-store/README.md) accepts the command
only if the routine is still at the expected position. These commands have
no public write routes.

## How to run or test it

Use the [Server test services](../../../test/README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/controls/routine-reassign.test.ts
```
