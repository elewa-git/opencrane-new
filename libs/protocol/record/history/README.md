# Change history

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Record messages](../README.md) › Change history

**Reviewing what happened in an organisation**

Choose a history filter → **Check entries and evidence** → Open an entry for more detail

## What this is

Giving permission to use a tool and hearing that it ran are two separate facts. Change
history lets a member see one while the other is still missing. These checks cover the
filters, entries and supporting evidence that a member may read.

## Where it fits

Server checks the reader's access before Projections reads the history, and the website
checks each reply before showing it.

This [Record](../README.md) package runs inside its callers. The
[Server routes](../../../../apps/server/src/audit/routes.ts) check the reader's
access before [Projections](../../../projections/audit/history/src/audit.ts) reads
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

### Business logic

```mermaid
flowchart TD
  decision{"Is a charge present?"} -->|Yes| yesPath["Show the known amount, even zero"]
  decision -->|No| noPath["Treat the amount as unknown"]
```

- Searches are checked, and each page has a limited number of entries.
- Private fields and unverified claims about who acted are rejected.
- Saved decisions, observed results and current charges stay separate.
- A missing charge can mean that accounting is still catching up, while a zero charge is a
  known amount.
- The list and the evidence for one entry are checked as separate pages.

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
