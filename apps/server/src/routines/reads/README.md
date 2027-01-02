# Public routine metadata

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Routines in Server](../README.md) › Public routine metadata

**Reviewing routines**

Ask for routines → **Check access and show details** → Open the run history

A member may want to know which routines exist and what happened on past runs. This step
returns the details they may see, including missed periods and skipped slots. Instructions,
messages and private links stay hidden.

## What it is responsible for

Show permitted metadata without exposing instructions, messages or private
links. The organisation-wide list requires an administrator. A change to the
underlying view can require a fresh page.

## Main files

- [Routes](routine-routes.ts) register the three GET endpoints under `/api/routines`.
- [Details](routine-read.ts) select the public fields and mark execution unavailable.
- [Page fields](page-fields.ts) check cursor length, page size and projection progress.
- [Lists](routine-list.ts) filter each page by the member’s current access.
- [History](routine-runs.ts) adds event times to runs, missed periods and skipped slots.

## How it connects

Signed-in members request these pages from Server, which checks saved membership and routine
ownership before replying.

[Server](../../server.ts) supplies the session settings, PostgreSQL projections
and event store. The [access checks](../../../../../libs/authz/README.md) use
saved membership and routine ownership before a response leaves Server.
[Pagination](../../../../../libs/projections/pagination/README.md) checks the
token before the reader compares the saved generation with the current one.

### Business logic

```mermaid
flowchart TD
  decision{"Reader has access?"} -->|Yes| yesPath["Show permitted details"]
  decision -->|No| noPath["Keep the routine hidden"]
```

- Each page is filtered by the member's current access.
- A change to the underlying view can mean the reader needs a fresh page.
- Routine details mark execution as unavailable.

## How to run or test it

Use the [Server test services](../../../test/README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/availability/routine-reads.test.ts
```
