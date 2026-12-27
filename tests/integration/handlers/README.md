# Handler integration tests

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Integration tests](../README.md) › Handler integration tests

**Checking background job handling before a change is merged**

A developer changes dispatch or queue code → **Integration tests exercise the change with real infrastructure** → The developer reviews any failures

Background jobs apply effects after an event has been saved. A fault here could lose work,
repeat it or run it in the wrong order.

## Where it fits

A developer or CI starts these suites. The results help decide whether a handler change needs
more work.

## Packages

- [Handler queue tests](queue/README.md)
- [Handler dispatch tests](dispatch/README.md)
