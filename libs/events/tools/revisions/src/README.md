# Revision checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Tool catalogue revisions](../README.md) › Revision checks

**Checking tool definitions against the catalogue**

Discover a server's tool list → **Check each saved definition** → Save the checked list

A review is only useful if the tool is still the one that was reviewed. These checks compare
each saved definition with its catalogue entry and calculate a short fingerprint, called a
digest, for tools and reviews. They also read the revision requirement declared by the
server.

## What it is responsible for

Compute tool and review digests and read the server’s declared revision requirement.

## Main files

[Catalogue checks](mcp-catalogue.ts) compare names, annotations, saved definitions
and the digest of the complete list.

## How it connects

The checks use [catalogue types](../../catalogue/src/discovery.ts) and the
[lossless reader](../../../json/src/lossless-json.ts). The
[event store](../../../../event-store/main/src/append-checks.logic.ts) calls them before writing.

### Business logic

- The digest must match the complete list, so a change to one tool affects the result for
  the whole list.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-tools-revisions` and the
[revision tests](../test/README.md).
