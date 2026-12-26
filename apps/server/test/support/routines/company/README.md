# Company approval examples for Routines

Prepare an assistant's company tool request for one saved occurrence.

## What it is responsible for

Keep the test's expected account, tool policy and approval choices independent
of the code that checks them. Distinguish an absent or changed approval from
an approval that was used twice.

## Main files

[Examples](examples.ts) name the fields, actors and choices that the test changes.
[Company history](history.ts) records the selected profile and approved occurrence.
[Fixture options](broker.types.ts) identify the occurrence and the changes to make.

## How it connects

The [company broker test](../../../routines/delivery/routine-company-broker.test.ts)
saves the approval and account history. The [recovery checks](../../../../src/routines/recovery/README.md)
verify that the recorded call, result and settlement belong to the same run.

## How to run or test it

With the [Server test services](../../../README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/delivery/routine-company-broker.test.ts
```
