# Starting a shared assistant session

Keep the selected assistant and payer together while Server checks a private session.

## What it is responsible for

Retain the original request when a reply is lost. Only the member can request
another attempt. Keep the transcript private even though a group pays.

## Main files

- [Shared session](shared-session.store.ts) checks saved progress before opening the session.
- [Session types](shared-session.types.ts) describe each step and the data kept for a retry.
- [Eligible assistants](session-assistants.ts) excludes assistants that cannot start a session.

## How it connects

The [picker](../../../src/app/features/conversations/shared/README.md) asks the
store for available assistants. The [workspace](../../../src/app/features/conversations/workspace/README.md)
opens once the new session is ready.

## How to run or test it

Run the [shared session checks](shared-session.store.spec.ts) with the picker tests.
