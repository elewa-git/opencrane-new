# Child publication tests

Check which updates need a saved result.

## What it is responsible for

Cover reviewed results, human progress updates and missing source fields.

## Main files

[Publication tests](child-publication.test.ts) use independent examples with each
source field removed in turn.

## How it connects

The tests use the [publication schema](../src/child-publication.ts) directly.
[Registry tests](../../../main/test/README.md) cover the complete saved event.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/conversations/children/test`.
