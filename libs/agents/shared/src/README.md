# Creation and visibility

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Agents](../../README.md) › [Shared assistants](../README.md) › Creation and visibility

**Setting up a shared assistant**

Receive the administrator's choices → **Check access and choices** → Save the assistant once

An administrator can give a group its own assistant and decide who pays for it. This code
checks the administrator's access and choices before saving, so a refused request does not
create an assistant. It also provides the list of assistants and the result of an earlier
saved request.

## What it is responsible for

Confirm that the request is allowed and save the group’s choices once.

## Main files

- [assistant-reads.ts](assistant-reads.ts) checks access, activity and saved creation requests.
- [commands.ts](commands.ts) checks the request and records `assistant.created`.

## How it connects

The [assistant routes](../../../../apps/server/src/assistants/routes.ts) call the
command from `@opencrane/agents-shared`. They use
`@opencrane/agents-shared/reads` for the list and the result of a saved command.

### Business logic

```mermaid
flowchart TD
  decision{"Do access and choices pass?"} -->|Yes| yesPath["Save the assistant"]
  decision -->|No| noPath["Refuse the request"]
```

- The administrator must have access at the time of the request, and the choices must be
  valid.
- The choices are saved once, and the saved result can be looked up later.

## How to run or test it

Follow the [shared assistant tests](../README.md#how-to-run-or-test-it).
