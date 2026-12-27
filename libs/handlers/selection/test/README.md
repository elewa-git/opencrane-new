# Worker selection tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Handlers](../../README.md) › [Worker selection](../README.md) › Worker selection tests

**Starting background workers**

Provide sample settings → **Compare the chosen jobs** → Catch a wrong selection

A small settings mistake can change which background jobs an installation runs. These tests
compare the chosen names and their order with independent examples, including blank settings
and a connection store that fails to open. A failure could mean that a needed job is
missing, or that a job starts without the service it depends on.

## What it is responsible for

Compare the default names and order to independent examples. Cover blank
settings, a failed store check and independent service addresses.

## Main files

- [Dispatcher cases](dispatcher-handlers.test.ts) exercise startup choices.

## How it connects

Use the [public selector](../src/dispatcher-handlers.ts). No queue or
database starts during these tests.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npx vitest run libs/handlers/selection/test/dispatcher-handlers.test.ts
```
