# Revision test cases

Check what the reader finds in a saved tool server reply.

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
