# Owner and administrator commands

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Routines in Server](../README.md) › Owner and administrator commands

**Managing a saved routine**

Review the routine → **Request a change** → Stop any active work

Routines sometimes need to be paused, handed to a new owner, retired or stopped partway
through a run. This step checks who is asking and which version of the routine they saw. It
then records the change.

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

Internal callers use these commands, as there is no public way to send them. A change is
saved only if the routine has not changed since it was checked.

[Authorisation](../../../../../libs/authz/README.md) checks the member’s rights.
The [event store](../../../../../libs/event-store/README.md) accepts the command
only if the routine is still at the expected position. These commands have
no public write routes.

### Business logic

- An owner or administrator can pause a routine, while retirement happens at the owner's
  request.
- A transfer needs a paused routine and a new owner with access to the assistant and paying
  group.
- A retry reuses a saved receipt only when the original request matches.
- Work needed to stop an active run is recorded separately.

## How to run or test it

Use the [Server test services](../../../test/README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/controls/routine-reassign.test.ts
```
