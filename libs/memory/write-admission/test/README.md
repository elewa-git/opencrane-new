# Memory write reservations and input

Check the queue and the two ways to read a request without running a service.

## What it is responsible for

Check the effect of a timeout or a duplicate request on the other members.
Verify that the caller receives the result of the requested validator.

## Main files

- [Write limits](memory-write-admission.test.ts) check order, capacity and expiry.
- [Input checks](command-input.test.ts) cover direct values, deferred reads,
  transformed replies and malformed input.

## How it connects

The tests call the [queue and request readers](../src/README.md) with a
controlled clock and local input examples. [Server tests](../../../../apps/server/test/memory/changes/README.md)
exercise competing requests through the service.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npx vitest run libs/memory/write-admission/test
```
