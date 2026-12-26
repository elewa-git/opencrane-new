# Welcome operations

A member can answer once and leave while a worker checks the answer.

## What it is responsible for

Use the member’s saved progress to check each survey, revision and welcome command.

## Main files

[Options](options.ts) separates the inputs used by the welcome from Server’s login settings.

- [entry.ts](entry.ts) chooses the destination after sign-in.
- [Survey](survey/README.md) checks each change against saved progress.
- [Persona](persona/README.md) builds and reads assistant instructions.
- [Welcome](welcome/README.md) checks the question, answer and archive choice.

## How it connects

[Server](../../../../../apps/server/src/onboarding/routes.ts) loads survey commands and
questions directly. [Ops](../../../../../apps/ops/src/worker.ts) loads the completion
handler and recovery through the [package exports](../package.json).

## How to run or test it

Use the [route and worker tests](../README.md#how-to-run-or-test-it).
