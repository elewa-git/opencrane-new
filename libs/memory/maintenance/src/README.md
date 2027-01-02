# Nightly settings and preparation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Nightly Memory settings and allowances](../README.md) › Nightly settings and preparation

**Setting up nightly Memory work**

Submit a settings change → **Check and save the choice** → Prepare a spending limit

Members with the right permissions can choose which assistant handles their nightly work and
who pays. The code here checks that choice, saves it and later prepares the night's spending
limit. Preparation starts no computer, model or tool call.

## What it is responsible for

Check the proposed assistant, payer and revision before saving settings.
Return the original receipt when a member repeats a change. A choice
can set a spending limit. The receipt keeps that amount separate from
actual spending.

## Main files

[The settings handler](binding.ts) checks the submitted change and the
history of the scope. [Nightly history](../../maintenance-history/README.md)
reads settings and nightly receipts.
[Receipt values](../../../protocol/memory/receipts/README.md) keep dispatch
disabled on every receipt.
[Preparation](maintenance-preparation.ts) checks the original night and
recovers a missing receipt if the allowance was already saved.
[Admission options](maintenance-root.types.ts) describe the supplied budget writer and checks.
[Access checks](maintenance-root.ts) confirm the member, assistant, payer,
computer and provider before asking Models to set the spending limit.
[Grant checks](nightly-grants.procedure-step.ts) confirm that the member and assistant may both do the work.
[Route checks](nightly-route.procedure-step.ts) choose the computer, model and correction policy.
[Saved records](nightly-records.schema.ts) are checked before either uses them.
[Refusals](maintenance-refusal.logic.ts) give the reason kept on the nightly receipt.
[Models](models/README.md) describe the settings, the planned review and its grants.

## How it connects

Server passes in the member's change, and the models process runs preparation.

[Server](../../../../apps/server/src/memory/README.md) supplies the session,
the requester and a connection to the Event Store.
[Memory access](../../main/README.md) checks the scope and its assistant.
[History](../../history/README.md) defines the conflict returned for a stale write. The [models process](../../../../apps/server/src/models-main.ts)
runs preparation. The [budget writer](../../../models/README.md)
checks spending limits and saves the allowance. Preparation starts no
computer, model or tool call.

### Business logic

- The assistant, payer and revision must pass checks before settings are saved.
- Repeating the same settings change returns its original receipt.
- If a night's allowance was saved but its receipt is missing, preparation recovers the
  receipt.
- Every receipt keeps dispatch disabled and shows the limit separately from actual spending.

## How to run or test it

Use the [Server test services](../../../../apps/server/README.md#how-to-run-or-test-it)
and run from the repository root.

```sh
nice -n 10 npm test -- apps/server/test/memory/maintenance/memory-maintenance-preparation.test.ts
nice -n 10 npm test -- apps/server/test/memory/maintenance -t 'maintenance|binding'
```
