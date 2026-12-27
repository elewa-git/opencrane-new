# Starting a shared assistant session

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › Starting a shared assistant session

**Starting a shared assistant chat**

Choose an assistant and payer → **Wait for Server's check** → Open the private session

A member can use a shared assistant that a group pays for. This part keeps the chosen
assistant and payer together while Server checks the new session, and the transcript stays
private.

## What it is responsible for

Retain the original request when a reply is lost. Only the member can request
another attempt. Keep the transcript private even though a group pays.

## Main files

- [Shared session](shared-session.store.ts) checks saved progress before opening the session.
- [Session types](shared-session.types.ts) describe each step and the data kept for a retry.
- [Eligible assistants](session-assistants.ts) excludes assistants that cannot start a session.

## How it connects

The picker uses it to list available assistants, and the workspace opens once the session is
ready.

The [picker](../../../src/app/features/conversations/shared/README.md) asks the
store for available assistants. The [workspace](../../../src/app/features/conversations/workspace/README.md)
opens once the new session is ready.

### Business logic

```mermaid
flowchart TD
  decision{"Is the session ready?"} -->|Yes| yesPath["Open the workspace"]
  decision -->|No| noPath["Keep the request for checking"]
```

- Assistants that cannot start a session are left out of the choices.
- A lost reply keeps the original request, and only the member can ask for another attempt.
- Group payment gives the group no access to the transcript.

## How to run or test it

Run the [shared session checks](shared-session.store.spec.ts) with the picker tests.
