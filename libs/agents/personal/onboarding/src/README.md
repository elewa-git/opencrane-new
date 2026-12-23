# Welcome operations

A member can answer once and leave while a worker checks the answer.

## What it is responsible for

Use the member’s saved progress to check each survey, revision and welcome command.

## Main files

[Options](options.ts) separates the inputs used by the welcome from Server’s login settings.

- [index.ts](index.ts) lists the operations available to the main package.
- [entry.ts](entry.ts) chooses the destination after sign-in.
- [Survey](survey/README.md) checks each change against saved progress.
- [Persona](persona/README.md) builds and reads assistant instructions.
- [Welcome](welcome/README.md) checks the question, answer and archive choice.

## How it connects

The [main package](../../../main/README.md) makes these operations available
to Server and Ops.

## How to run or test it

Use the [route and worker tests](../README.md#how-to-run-or-test-it).
