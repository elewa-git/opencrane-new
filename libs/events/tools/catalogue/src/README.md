# Tool catalogue schemas

Browser settings and event readers check the same discovered tools.

## What it is responsible for

Check the tool list, dates, review and publication without connecting to a server.

## Main files

[Discovery](discovery.ts) names both catalogue changes and inspections. It
checks the reported tools and the inspection window. A failed inspection
cannot extend the previous expiry.
[Modes](modes.ts) defines the account choices and when a tool needs approval.
[Review](review.ts) checks the account and access mode recorded for a tool.
[Publication](publication.ts) checks the command to publish or withdraw a tool server.

## How it connects

The schemas use [common event fields](../../../fields/README.md).
The [package guide](../README.md) identifies the callers that authorise writes.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-tools-catalogue` at the repository root.
