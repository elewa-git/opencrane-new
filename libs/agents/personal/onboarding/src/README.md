# Welcome operations

A member can answer once and leave while a worker checks the answer.

## What it is responsible for

Keep the question, completion checks and recovery rules together.

## Main files

[Options](options.ts) separates the inputs used by the welcome from Server’s login settings.

- [index.ts](index.ts) exports the script, handler and recovery function.
- [Welcome](welcome/README.md) implements these operations.

## How it connects

The [main package](../../../main/README.md) makes these operations available
to Server and Ops.

## How to run or test it

Use the [route and worker tests](../README.md#how-to-run-or-test-it).
