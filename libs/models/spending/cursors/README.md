# Spending report cursors

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Spending reports](../README.md) › Spending report cursors

**Reviewing model spending**

Read the first page → **Check the saved place** → Show the next rows

## What this is

Someone reading October's calls expects the next page to carry on from the last row they
saw. A cursor is a signed value that remembers that place, along with the filters and the
version of the spending tables. Checking it stops a place saved in one report from being
used in another.

## Where it fits

The page readers use the checked position to skip rows already shown, while Server handles
restarts and checks the reader's access on every request.

This [Models](../../README.md) library runs inside the back end.
The [page readers](../pages/README.md) use it to
continue through spending rows in PostgreSQL. The [Server routes](../../../../apps/server/src/models/README.md)
handle requests to start again and check the reader's access on each request.

```mermaid
flowchart LR
  server["apps/server<br/>spending routes"] -.-> cursor["Spending cursors<br/>saved page positions"]
  pages["Models<br/>page readers"] -.-> cursor
  cursor -.-> queries["Protocol spending<br/>report queries"]
  cursor -.-> digest["Events<br/>filter digest"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the place match this report?"} -->|Yes| yesPath["Continue after the last row"]
  decision -->|No| noPath["Restart the report"]
```

- Each saved place belongs to one report, one set of filters and one silo.
- Changing the month from October to November makes the old place invalid, so the reader
  starts again from the first call.
- The position is checked before it is returned, and an invalid one leads the caller to
  restart the report.
- Holding a saved place gives no permission to read the report, so access is checked
  separately.

## What it is responsible for

- Sign the last position shown, table version and filters in a [shared reader](src/README.md).
- Check that the saved position belongs to this report before returning it.
- Ask the caller to restart a report when a saved position is invalid.

## Processes it handles

An administrator asks for the next page of calls in October. The reader uses
the saved position to skip the calls already shown. Switching to November
makes that position invalid, so the reader starts again from the first call.

## How to run or test it

Run from the repository root. These checks need no database or running service.

```sh
nice -n 10 npm run typecheck -w @opencrane/models-spending-cursors
nice -n 10 npx vitest run libs/models/spending/cursors/test
```

Create the next value using the table version and last position from a call page.

```ts
import { continuation } from '@opencrane/models-spending-cursors/calls';

function nextCalls(secret: string, silo: string, generation: number, position: number)
{
  const query = { limit: 20, month: '2026-10' };
  const page = continuation(secret, silo, query);
  return page.next(generation, position);
}
```

## Where to read more

See [the report rules](README.robot.md), [the three readers](src/README.md)
and [the tests](test/README.md). The [page guide](../pages/README.robot.md#deadlines-and-rebuilding)
explains what happens after workers rebuild the tables.
