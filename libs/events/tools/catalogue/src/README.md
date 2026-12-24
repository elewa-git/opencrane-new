# Discovery schemas

Browser settings and event readers check the same discovered tools.

## What it is responsible for

Validate the reported tools, hosted run and dates without doing network or database work.

## Main files

[discovery.ts](discovery.ts) defines the four schemas and the time window.

## How it connects

The schemas use [common event fields](../../../fields/README.md).
The [package guide](../README.md) identifies the callers that authorise writes.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-tools-catalogue` at the repository root.
