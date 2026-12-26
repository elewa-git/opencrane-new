# Reading saved nightly choices

Return the current settings, a page of history or one receipt.

## What it is responsible for

Keep the read position stable and recheck it before returning a reply.
Do not schedule work or write events.

## Main files

[History](history.ts) reads the settings and returns a safe reference for
each decision. It can use that reference to open a single receipt.
[History types](history.types.ts) describe the page, the settings and
the read position shared by the queries.

## How it connects

[Server](../../../../apps/server/src/memory/README.md) supplies the requester.
[Memory history](../../history/README.md) checks the read position.
[Projections](../../../projections/main/README.md) identifies changed facts.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
