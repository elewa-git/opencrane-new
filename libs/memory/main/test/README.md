# Memory history tests

These tests check what a caller can read when Memory has already kept a copy
of the events for a stream.

## What it is responsible for

Check that the next read asks only for later events. Changing a returned
event must leave earlier checks intact. Refuse reads for another silo or
after the caller's deadline, even when the events are already available.

## Main files

- [Memory history tests](memory-history.test.ts) compare the rows read from
  the event store with those returned for an earlier access check.

## How it connects

The [history reader](../src/memory-history.ts) uses a real NATS stream in
the test fixture. The [Memory package](../README.md) uses these rows to
check access to saved facts. Each caller checks permissions afresh.

## How to run or test it

Run from the repository root with the [test services](../README.robot.md) available.

```sh
nice -n 10 npm test -- libs/memory/main/test/memory-history.test.ts
```
