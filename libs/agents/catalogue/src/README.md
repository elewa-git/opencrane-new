# Reading each page of a catalogue

An MCP server may supply a long list in several replies.

## What it is responsible for

Request the description and the pages in order. Return a complete snapshot
with the earliest expiry, or refuse the list.

## Main files

[discover.ts](discover.ts) follows each cursor, keeps a set of names and
checks the byte limits before returning a result.

## How it connects

[Gateway](../../../../apps/agent-gateway/src/discovery/README.md) chooses the
destination and sends requests. [Tools](../../../tools/discovery/src/README.md)
checks the replies. [Event revisions](../../../events/tools/revisions/README.md)
calculate a digest from the accepted definitions.

## How to run or test it

Run the [catalogue agent checks](../README.md#how-to-run-or-test-it).
