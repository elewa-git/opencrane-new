# Memory dispatch checks

Exercise late changes to a loaded fact or its permissions while a tool call is waiting.

## What it is responsible for

Save an edit or revocation without updating the projections first. Check that the
gateway reads the new rows before sending the request or charging the account.

## Main files

- [Installation](installation.ts) creates a turn with permission to read and write
  private facts. Each test starts its own Server and Agent Gateway.
- [Renewal bridge](renewal-bridge.ts) connects a Computer that requests a fresh token.
- [Examples](examples.ts) supply the expected policy and dispatch results independently
  of the code under test.
- [memory-dispatch-changes.ts](memory-dispatch-changes.ts) records stream positions and inserts a change during admission.
- [memory-dispatch-changes.types.ts](memory-dispatch-changes.types.ts) names each change and describes the append required by a case.

## How it connects

Use the Models fixture's event store and budget actor. The production access check
decides whether the call can proceed.

## How to run or test it

Use the [dispatch tests](../../../memory/dispatch/README.md) to run these fixtures
against a temporary installation.
