# Tool catalogue schemas

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Tool catalogue records](../README.md) › Tool catalogue schemas

**Adding a tool server to an organisation**

Inspect the server's tools → **Check the reported list and review** → Publish or withdraw the server

A tool list passes through several hands between inspection and publication. These
definitions give the settings page and the event readers one shared way to check the tools,
dates, review and publication. They never connect to a server.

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

Callers that authorise changes use these definitions to check a record, then make the
permission decision themselves.

The schemas use [common event fields](../../../fields/README.md).
The [package guide](../README.md) identifies the callers that authorise writes.

### Business logic

- The access mode recorded in the review determines when a tool call needs approval.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-tools-catalogue` at the repository root.
