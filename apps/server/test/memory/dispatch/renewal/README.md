# Renewing a turn with private facts

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Memory request fixtures](../../README.md) › [Checking Memory before dispatch](../README.md) › Renewing a turn with private facts

**Continuing a private assistant turn**

Work with facts already received → **Recheck access for renewal** → Continue with a fresh credential

A longer piece of work may need a fresh credential before the assistant has finished. Server
must first confirm that the member, the assistant and every loaded fact still have
permission. A failing test could mean that work continues after access was withdrawn, or
that the initial private input is sent a second time.

## What it is responsible for

Release a fresh credential only while the member, assistant and loaded facts
still have permission. Never send the initial private input a second time.

## Main files

- [Renewal](renewal.test.ts) covers successful renewal, expiry, replay after
  restart and another recall during signing.
- [Revocation](revocation.test.ts) changes access, facts or the turn itself
  during the last checks before Server returns a signed token.

## How it connects

The test Computer sends numbered reports over its connection, and the tests inspect the
acknowledgements and the positions Server read from the event store.

The [test Computer](../../../support/memory/dispatch/renewal-bridge.ts) sends
numbered turn reports over a WebSocket. The tests inspect acknowledgements
and the positions read from the event store.

## How to run or test it

Prepare the [dispatch services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/dispatch/renewal
```
