# Nightly settings and history

A scope is one person's facts, a group's facts or an assistant's notes.
Members with the right permissions can choose an assistant and payer for
that scope's nightly work.

## What it is responsible for

Check the proposed assistant, payer and revision before saving settings.
Return a permitted page of earlier choices or one saved receipt. A choice
can reserve an allowance. The receipt keeps that amount separate from
actual spending.

## Main files

[The settings handler](binding.ts) checks the submitted change and the
history of the scope. It also reads settings and nightly receipts.

## How it connects

[Server](../../../../../apps/server/src/memory/README.md) supplies the session,
the requester and connections to the Event Store and PostgreSQL.
[Memory access](../../../main/README.md) checks the scope and its assistant.
[History](../../../history/README.md) checks the read position and issues
page references. The scheduled job runs separately.

## How to run or test it

Use the [Server test services](../../../../../apps/server/README.md#how-to-run-or-test-it)
and run from the repository root.

```sh
nice -n 10 npm test -- apps/server/test/memory-maintenance-preparation.test.ts
nice -n 10 npm test -- apps/server/test/memory.test.ts -t 'maintenance|binding'
```
