# Administration of spending limits and unsettled calls

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Budget checks](../README.md) › Administration of spending limits and unsettled calls

**Checking spending controls**

Inspect limits and costs → **Test an administrator's change** → Recover the original receipt

Owners and administrators can change a spending limit or resolve a call whose final charge
is uncertain. These tests check that they still have permission when the change is made. A
failure could let the wrong person change a limit, charge the wrong payer or lose the
original outcome after a missed reply.

## What it is responsible for

A change must still be authorised when the history finishes loading. Replaying
the budget must preserve the original outcome, including when the browser
never received the reply.

## Main files

- [Spending](spending.test.ts) checks who may change a limit, which payer is
  charged and how the caller recovers the original receipt.
- [Unsettled calls](effects.test.ts) checks the list and detail pages and
  whether the caller can settle or release a hold that is still current.

## How it connects

Each case uses its own budget writer and the same signed commands an administrator sends
through Server.

The [test installation](../../support/tools/administration/README.md)
gives each case an isolated budget writer. The
[spending fixtures](../../support/budgets/README.md) exercise the same
signed commands that the administrator sends through Server.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/administration
```
