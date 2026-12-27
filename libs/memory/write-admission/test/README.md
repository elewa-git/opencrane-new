# Memory write reservations and input

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Admitting a Memory write](../README.md) › Memory write reservations and input

**Saving or correcting a fact**

Set up sample requests → **Test the queue and input** → Compare with expected results

One member's timeout or repeated request should not hold up other people's writes. These
tests check the order, limits and expiry of the queue, and whether malformed input is
caught. They use a controlled clock and local examples, so no running service is needed.

## What it is responsible for

Check the effect of a timeout or a duplicate request on the other members.
Verify that the caller receives the result of the requested validator.

## Main files

- [Write limits](memory-write-admission.test.ts) check order, capacity and expiry.
- [Input checks](command-input.test.ts) cover direct values, deferred reads,
  transformed replies and malformed input.

## How it connects

Maintainers use the results to check the queue and input readers, while separate Server
tests cover competing requests through the service.

The tests call the [queue and request readers](../src/README.md) with a
controlled clock and local input examples. [Server tests](../../../../apps/server/test/memory/changes/README.md)
exercise competing requests through the service.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npx vitest run libs/memory/write-admission/test
```
