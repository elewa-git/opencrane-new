# Worker subscription tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Handlers](../../README.md) › [Worker subscriptions](../README.md) › Worker subscription tests

**Upgrading background workers**

Supply old and new lists → **Check the reported changes** → Catch a wrong upgrade plan

An upgrade plan depends on knowing exactly which event subscriptions changed. These tests
cover additions, removals, ordering, older queue names and malformed lists, and check each
worker against the event catalogue. A failure could mean that an upgrade misses earlier
events, overlooks a retired job or accepts bad data before replay begins.

## What it is responsible for

Preserve older queue names and reject malformed data before any replay starts.

## Main files

- [changes.test.ts](changes.test.ts) checks ordering, additions, removals and invalid lists.
- [registration.test.ts](registration.test.ts) checks each worker against the event catalogue.

## How it connects

The tests call the [comparison](../src/changes.ts) directly. The
[dispatcher upgrade tests](../../../../tests/integration/handlers/dispatch/test/upgrade.test.ts) cover the lock, queue and event log.

## How to run or test it

Run these checks from the repository root without starting any services.

```sh
nice -n 10 npx vitest run libs/handlers/subscriptions/test
```
