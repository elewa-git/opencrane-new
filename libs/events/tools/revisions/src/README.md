# Revision checks

Check each saved tool definition before using a catalogue or a review.

## What it is responsible for

Compute tool and review digests and read the server’s declared revision requirement.

## Main files

[Catalogue checks](mcp-catalogue.ts) compare names, annotations, saved definitions
and the digest of the complete list.

## How it connects

The checks use [catalogue types](../../catalogue/src/discovery.ts) and the
[lossless reader](../../../json/src/lossless-json.ts). The
[event store](../../../../event-store/main/src/contract.ts) calls them before writing.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-tools-revisions` and the
[revision tests](../test/README.md).
