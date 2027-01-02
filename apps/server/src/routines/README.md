# Routines in Server

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server entry points and requests](../README.md) › Routines in Server

**Running a scheduled routine**

Save a routine → **Check a change or run** → Review the run history

A routine is work an assistant is set up to do on a schedule. This part of the server lets
people inspect saved routines and trace how a pause, transfer or stop affects a run.
Scheduling itself remains disabled here.

## What it is responsible for

Server offers read-only HTTP routes. The commands that pause, stop, transfer
or retire work are internal. A saved stop records the intent to stop a run.
It does not confirm that the Computer has stopped or the budget has closed.

## Main files

- [Command inputs](command-inputs.ts) check saved revisions and evidence references.
- [Execution types](execution.types.ts) keep the selected Computer, sender and budget checks together.
- [Verification types](verification.types.ts) bind a saved run to its tool account and payer.
- [Routine choices](choices.ts) name permissions, outcomes, replies and time limits.
- [Reads](reads/README.md) return permitted metadata and run history.
- [Management](management/README.md) checks an owner or administrator’s request.
- [Restrictions](restrictions/README.md) check company access, lost permissions
  and expired approvals.
- [Preparation](preparation/README.md) checks a claim and prepares a private session.
- [Delivery](delivery/README.md) covers a single attempt to start a prepared turn.
- [Recovery](recovery/README.md) applies saved stops and verifies the saved result and charge.

## How it connects

Server offers the read requests to callers, while Ops owns the background checks for
scheduled work.

[Server](../server.ts) registers the read routes. The commands verify permissions
against saved events. [Ops](../../../ops/src/routines/README.md) owns the background
checks for scheduled work. Registering these routes leaves scheduling disabled.

### Business logic

- Signed-in members can read the routine details they may see, while commands that pause,
  stop, transfer or retire routines are internal.
- A saved stop records the intent to stop, so the Computer may still be running and the
  budget may still be open.
- Lost permissions and expired approvals can restrict a routine.

## How to run or test it

Use the [Server test services](../../test/README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines
```
