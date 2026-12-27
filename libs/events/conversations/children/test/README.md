# Child publication tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Conversation events](../../README.md) › [Child conversation records](../README.md) › Child publication tests

**Handing work to a separate chat**

Finish the child work → **Test the shared update** → Publish to the parent

People reading the parent chat should be able to trace a reviewed result to the work that
produced it. These tests remove each source field in turn and also try ordinary progress
updates written by a person. A failure could mean that a result appears without its source,
or that a member's simple progress update is wrongly blocked.

## What it is responsible for

Cover reviewed results, human progress updates and missing source fields.

## Main files

[Publication tests](child-publication.test.ts) use independent examples with each
source field removed in turn.

## How it connects

The tests use the [publication schema](../src/child-publication.ts) directly.
[Registry tests](../../../../../tests/events/children/README.md) cover the complete saved event.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/conversations/children/test`.
