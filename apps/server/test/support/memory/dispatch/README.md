# Memory dispatch checks

Exercise late changes to a loaded fact or its permissions while a tool call is waiting.

## What it is responsible for

Save an edit or revocation without updating the projections first. Check that the
gateway reads the new rows before sending the request or charging the account.

## Main files

- [memory-dispatch-changes.ts](memory-dispatch-changes.ts) records stream positions and inserts a change during admission.
- [memory-dispatch-changes.types.ts](memory-dispatch-changes.types.ts) names each change and describes the append required by a case.

## How it connects

Use the Models fixture's event store and budget actor. The production access check
decides whether the call can proceed.

## How to run or test it

With the [Server test services](../../../README.md) running, use
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory-dispatch.test.ts`.
