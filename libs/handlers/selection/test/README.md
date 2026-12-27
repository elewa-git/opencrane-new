# Worker selection tests

Check the list that Ops uses to start and upgrade background jobs.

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
