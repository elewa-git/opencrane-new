# Routine visibility and status

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Routine requests](../README.md) › Routine visibility and status

**Managing scheduled work**

Open the Routine list → **Check status and pause or retire** → Check a retry after retirement

Routine owners need a reliable list of their scheduled work, and administrators need to be
able to pause it. These tests check who sees each Routine and what a retry returns after one
is retired. A failure could show someone the wrong work, or mix old and new results when
membership or ownership changes while the list is being read.

## What it is responsible for

Check what owners may list, how an administrator pauses work and what a retry returns after
retirement.

## Main files

- [routine-admin-pause.test.ts](routine-admin-pause.test.ts)
- [routine-pause.test.ts](routine-pause.test.ts)
- [List checks](routine-list.test.ts) verify each page against the public metadata
  contract. They cover membership changes and a new owner during a read. A changed
  page must return a restart reply, even when the previous token was valid.
- [routine-reads.test.ts](routine-reads.test.ts)
- [routine-retire.test.ts](routine-retire.test.ts)

## How it connects

Developers use the results to confirm that a reader must start the list again if it changes
between pages, even when their earlier place was valid.

[Routine fixtures](../../support/routines/README.md) provide a recorded run and the Computer
that can receive it.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/availability
```
