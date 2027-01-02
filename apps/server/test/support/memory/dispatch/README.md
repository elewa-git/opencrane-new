# Memory dispatch checks

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Memory tool fixtures](../README.md) › Memory dispatch checks

**Checking an assistant's private Memory**

Load a fact and start a tool call → **Save a late edit or revocation** → Check the gateway's final decision

Someone may edit a fact or remove access while an assistant's tool call is waiting. These
fixtures save that late change before the searchable copies have caught up, then check that
the gateway reads the newest records. A failure could mean that a call was sent, or an
account charged, using facts or permissions that had already changed.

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

Dispatch tests use this setup with the production access check, which decides whether the
waiting call can proceed.

Use the Models fixture's event store and budget actor. The production access check
decides whether the call can proceed.

## How to run or test it

Use the [dispatch tests](../../../memory/dispatch/README.md) to run these fixtures
against a temporary installation.
