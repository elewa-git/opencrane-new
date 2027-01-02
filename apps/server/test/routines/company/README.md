# Routine company access

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Routine requests](../README.md) › Routine company access

**Running scheduled work with a company account**

Choose an account and tool → **Recheck company access** → Prepare the delivery

A Routine may use a company account that its owner selected some time ago. Access can be
withdrawn or a credential replaced before the work runs, so these tests change one saved
record at a time. A failure could mean that a Routine used an account or tool after its
permission had gone.

## What it is responsible for

Check the grants for the owner and assistant, the selected profile, the saved tool price
and the account held by the credential service. A change during the check can invalidate a
decision before the service sends a request.

## Main files

[Company checks before a run](routine-company-preflight.test.ts) change one record at a time.
They cover missing and revoked grants, incomplete OAuth edits and replacements of a credential
between the final check and use.

## How it connects

The tests exercise the Server's access check with a local credential reader and confirm that
no tool call or payment was recorded, before the delivery tests cover the next step.

The [Server access check](../../../src/routines/restrictions/routine-company-preflight.ts) reads the saved selection
from NATS and verifies grants in OpenFGA. The tests use a local credential reader and check
that no tool call or payment was recorded. [Delivery tests](../delivery/README.md) cover the
next step.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/company
```
