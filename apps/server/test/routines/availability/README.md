# Routine visibility and status

Follow the list and status a routine owner sees.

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

[Routine fixtures](../../support/routines/README.md) provide a recorded run and the Computer
that can receive it.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/availability
```
