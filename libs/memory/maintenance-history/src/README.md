# Reading saved nightly choices

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Nightly Memory history](../README.md) › Reading saved nightly choices

**Reviewing nightly Memory work**

Receive the member's request → **Read the saved choices** → Recheck the read position

A member looking back at nightly work needs a consistent record of what was decided. These
readers return the current settings, a page of history or a single receipt. They only read,
so they never schedule work or write events.

## What it is responsible for

Keep the read position stable and recheck it before returning a reply.
Do not schedule work or write events.

## Main files

[History](history.ts) reads the settings and returns a safe reference for
each decision. It can use that reference to open a single receipt.
[History types](history.types.ts) describe the page, the settings and
the read position shared by the queries.
[Outstanding review](outstanding-review.procedure-step.ts) works out whether facts still need a review.
[History page](history-page.logic.ts) fits the saved choices into one page.
[Run reference](run-reference.logic.ts) hides the event position of each run.
[Models](models/README.md) describe the rows returned by each query.

## How it connects

Server supplies the requester and receives the page or receipt to return.

[Server](../../../../apps/server/src/memory/README.md) supplies the requester.
[Memory history](../../history/README.md) checks the read position.
[Projections](../../../projections/main/README.md) identifies changed facts.

### Business logic

- The read position must stay the same from the first query to the final check.
- Each decision comes with a safe reference that can open its receipt later.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
