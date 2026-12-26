# Change history

## What this is

Check the history entries, filters and supporting evidence a member may read.
For example, giving permission to use a tool and hearing that it ran are
two separate facts. History can show one while the other is still missing.

## Where it fits

This [Record](../README.md) package runs inside its callers. The
[Server routes](../../../../apps/server/src/audit/routes.ts) check the reader's
access before [Projections](../../../projections/main/src/audit.ts) reads
history from PostgreSQL. The [Web store](../../../../apps/web/state/record/README.md)
checks the reply before showing it. The checks themselves need no database
or network connection. The [spending contract](../../models/spending/README.md)
names the same charge states for call history and spending reports.

```mermaid
flowchart LR
  web["Web<br/>history store"] -->|requests a page| server["Server<br/>access checks"]
  server -->|reads visible entries| views["Projections<br/>saved changes"]
  web -.-> checks["Protocol<br/>history checks"]
  server -.-> checks
  views -.-> checks
  checks -.-> fields["Events<br/>request references"]
  checks -.-> spending["Spending contract<br/>charge states"]
```

## What it is responsible for

- Check a search and limit the number of entries on each page.
- Use the same [request reference](../../../events/fields/README.md) in searches and results.
- Reject private fields and unverified claims about who acted.
- Keep saved decisions, observed results and current charges separate.

## Processes it handles

A member can filter the list to changes affecting people. On opening one
entry they can ask for more evidence about that change. The website checks
each page separately. An absent charge can mean that accounting is still
catching up. A zero charge means the amount is known.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-record-history
nice -n 10 npx vitest run libs/protocol/record/history/test
```

This request uses the default page size of twenty entries.

```ts
import { auditFilterSchema } from '@opencrane/protocol-record-history';

const search = auditFilterSchema.parse({ family: 'members' });
```

## Where to read more

- [Fields and limits](README.robot.md) explains the evidence behind each entry.
- [Checks](src/README.md) and [examples](test/README.md) show what a reply may contain.
- [Protocol](../../README.md) lists related checks for the website and server.
