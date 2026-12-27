# Worker subscription tests

Check how the worker compares installed and proposed event subscriptions.

## What it is responsible for

Preserve older queue names and reject malformed data before any replay starts.

## Main files

- [changes.test.ts](changes.test.ts) checks ordering, additions, removals and invalid lists.
- [registration.test.ts](registration.test.ts) checks each worker against the event catalogue.

## How it connects

The tests call the [comparison](../src/changes.ts) directly. The
[dispatcher upgrade tests](../../main/test/upgrade.test.ts) cover the lock, queue and event log.

## How to run or test it

Run these checks from the repository root without starting any services.

```sh
nice -n 10 npx vitest run libs/handlers/subscriptions/test
```
