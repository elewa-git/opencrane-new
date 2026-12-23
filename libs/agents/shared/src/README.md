# Creation and visibility

An administrator can give a group an assistant and choose who pays.

## What it is responsible for

Confirm that the request is allowed and save the group’s choices once.

## Main files

- [assistant-reads.ts](assistant-reads.ts) checks access, activity and saved creation requests.
- [commands.ts](commands.ts) checks the request and records `assistant.created`.
- [index.ts](index.ts) exports `createSharedAssistant`.

## How it connects

The [assistant routes](../../../../apps/server/src/assistants/routes.ts) call the
command through the [main package](../../main/README.md). They use
`@opencrane/agents-shared/reads` for the list and the result of a saved command.

## How to run or test it

Follow the [shared assistant tests](../README.md#how-to-run-or-test-it).
