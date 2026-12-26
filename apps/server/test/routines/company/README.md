# Routine company access

Check whether a Routine may still use the company account and the tool that its owner selected.

## What it is responsible for

Check the grants for the owner and assistant, the selected profile, the saved tool price
and the account held by the credential service. A change during the check can invalidate a
decision before the service sends a request.

## Main files

[Company checks before a run](routine-company-preflight.test.ts) change one record at a time.
They cover missing and revoked grants, incomplete OAuth edits and replacements of a credential
between the final check and use.

## How it connects

The [Server access check](../../../src/routines/restrictions/routine-company-preflight.ts) reads the saved selection
from NATS and verifies grants in OpenFGA. The tests use a local credential reader and check
that no tool call or payment was recorded. [Delivery tests](../delivery/README.md) cover the
next step.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/company
```
