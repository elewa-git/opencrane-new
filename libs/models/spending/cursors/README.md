# Spending report cursors

## What this is

Keep the next spending page tied to the same report and silo.
A cursor is a signed value that remembers where a reader stopped. A reader
who changes the report filters may need to start again.

## Where it fits

This [Models](../../README.md) library runs inside the back end.
The [page readers](../../main/src/budgets/accounting/README.md) use it to
continue through spending rows in PostgreSQL. The [Server routes](../../../../apps/server/src/models/README.md)
handle requests to start again and check the reader's access on each request.

```mermaid
flowchart LR
  server["apps/server<br/>spending routes"] -.-> cursor["Spending cursors<br/>saved page positions"]
  pages["Models<br/>page readers"] -.-> cursor
  cursor -.-> queries["Protocol spending<br/>report queries"]
  cursor -.-> digest["Events<br/>filter digest"]
```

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
and [the tests](test/README.md). The [accounting guide](../../main/README.robot.md#spending-page-continuations)
explains what happens after workers rebuild the tables.
