# Routines in Server

Use these handlers to inspect saved routines and trace how a change affects a run.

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

[Server](../server.ts) registers the read routes. The commands verify permissions
against saved events. [Ops](../../../ops/src/routines/README.md) owns the background
checks for scheduled work. Registering these routes leaves scheduling disabled.

## How to run or test it

Use the [Server test services](../../test/README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines
```
