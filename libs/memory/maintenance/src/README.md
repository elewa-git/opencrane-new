# Nightly settings and preparation

A scope is one person's facts, a group's facts or an assistant's notes.
Members with the right permissions can choose an assistant and payer for
that scope's nightly work.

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

## How it connects

[Server](../../../../apps/server/src/memory/README.md) supplies the session,
the requester and a connection to the Event Store.
[Memory access](../../main/README.md) checks the scope and its assistant.
[History](../../history/README.md) defines the conflict returned for a stale write. The [models process](../../../../apps/server/src/models-main.ts)
runs preparation. The [budget writer](../../../models/main/README.md)
checks spending limits and saves the allowance. Preparation starts no
computer, model or tool call.

## How to run or test it

Use the [Server test services](../../../../apps/server/README.md#how-to-run-or-test-it)
and run from the repository root.

```sh
nice -n 10 npm test -- apps/server/test/memory/maintenance/memory-maintenance-preparation.test.ts
nice -n 10 npm test -- apps/server/test/memory/maintenance -t 'maintenance|binding'
```
