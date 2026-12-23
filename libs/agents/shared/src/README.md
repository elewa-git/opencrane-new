# Creation command

An administrator can give a group an assistant and choose who pays.

## What it is responsible for

Confirm that the request is allowed and save the group’s choices once.

## Main files

- [commands.ts](commands.ts) checks the request and records `assistant.created`.
- [index.ts](index.ts) exports `createSharedAssistant`.

## How it connects

The [assistant routes](../../../../apps/server/src/assistants/routes.ts) call the
command through the [main package](../../main/README.md).

## How to run or test it

Follow the [shared assistant tests](../README.md#how-to-run-or-test-it).
