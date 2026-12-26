# Tool request checks

Read these checks when a member submits a suggestion or an administrator answers it.

## What it is responsible for

Validate saved fields and the writer. The command decides who may answer.

## Main files

[Add-on requests](addon-requests.ts) provides the input checks, saved event definitions
and the check that matches the actor to the event.

## How it connects

[Commands](../../../../tools/addons/README.md) and the [parser](../../../main/src/parse.ts)
import the same checks. Neither the schemas nor the examples write to the event store.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/tools/test/addon-requests.test.ts`.
The [package guide](../README.md) shows how to check a decision.
