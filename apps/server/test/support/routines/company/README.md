# Company approval examples for Routines

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Routine sender fixtures](../README.md) › Company approval examples for Routines

**Approving a routine's company tool request**

Prepare one saved run of a routine → **Change, remove or reuse its approval** → Check the recorded call and settlement

A routine is designed to need approval for a company tool request, tied to that particular
run. These examples let tests present an absent, changed or reused approval and tell those
cases apart. A failure could mean that a tool ran without valid approval, or that its result
and cost were attached to another run.

## What it is responsible for

Keep the test's expected account, tool policy and approval choices independent
of the code that checks them. Distinguish an absent or changed approval from
an approval that was used twice.

## Main files

[Examples](examples.ts) name the fields, actors and choices that the test changes.
[Company history](history.ts) records the selected profile and approved occurrence.
[Fixture options](broker.types.ts) identify the occurrence and the changes to make.

## How it connects

The company broker test saves this approval and account history, and recovery checks confirm
that the call, result and settlement belong together.

The [company broker test](../../../routines/delivery/routine-company-broker.test.ts)
saves the approval and account history. The [recovery checks](../../../../src/routines/recovery/README.md)
verify that the recorded call, result and settlement belong to the same run.

## How to run or test it

With the [Server test services](../../../README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/delivery/routine-company-broker.test.ts
```
