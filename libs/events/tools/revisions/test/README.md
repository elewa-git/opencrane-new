# Revision test cases

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Tool catalogue revisions](../README.md) › Revision test cases

**Testing how tool server replies are read**

Take an example reply → **Read its revision requirement** → Compare with the expected result

Tool servers may leave out a revision requirement or send one that is badly formed. These
tests check that the reader can tell those cases apart, using independent JSON examples and
no live server. A failure could mean that a broken reply is mistaken for a missing
declaration, a large number is changed, or two matching objects look different because their
fields are in another order.

## What it is responsible for

Distinguish absent declarations from malformed replies. Preserve large numbers
and compare objects independently of field order.

## Main files

[Revision tests](mcp-revision.test.ts) use independent JSON examples.

## How it connects

The [catalogue reader](../src/mcp-catalogue.ts) relies on the
[lossless JSON checks](../../../json/README.md). No live server is needed.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/tools/revisions/test`.
