# Memory history tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Memory access and saved facts](../README.md) › Memory history tests

**Checking reused Memory history**

Keep a copy of earlier events → **Read only the later events** → Refuse wrong or late requests

Memory keeps a copy of events it has already read, which saves reading them all again. These
tests check that reusing the copy still gives each caller a complete and safe history. A
failure could mean missed events, altered evidence from an earlier check, or a read that
should have been refused.

## What it is responsible for

Check that the next read asks only for later events. Changing a returned
event must leave earlier checks intact. Refuse reads for another silo or
after the caller's deadline, even when the events are already available.

## Main files

- [Memory history tests](memory-history.test.ts) compare the rows read from
  the event store with those returned for an earlier access check.

## How it connects

The tests compare rows from a real event stream with those returned for an earlier access
check. They also try reads for another silo and reads after the caller's deadline, both of
which must be refused even when the events are already held.

The [history reader](../src/memory-history.ts) uses a real NATS stream in
the test fixture. The [Memory package](../README.md) uses these rows to
check access to saved facts. Each caller checks permissions afresh.

## How to run or test it

Run from the repository root with the [test services](../README.robot.md) available.

```sh
nice -n 10 npm test -- libs/memory/main/test/memory-history.test.ts
```
