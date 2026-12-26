# Renewing a turn with private facts

Check whether a Computer can keep working with facts it received earlier.

## What it is responsible for

Release a fresh credential only while the member, assistant and loaded facts
still have permission. Never send the initial private input a second time.

## Main files

- [Renewal](renewal.test.ts) covers successful renewal, expiry, replay after
  restart and another recall during signing.
- [Revocation](revocation.test.ts) changes access, facts or the turn itself
  during the last checks before Server returns a signed token.

## How it connects

The [test Computer](../../../support/memory/dispatch/renewal-bridge.ts) sends
numbered turn reports over a WebSocket. The tests inspect acknowledgements
and the positions read from the event store.

## How to run or test it

Prepare the [dispatch services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/dispatch/renewal
```
