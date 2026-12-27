# Projections

## What this is

Projections turns saved changes into tables that people can browse and search.
Opening the member directory should not require reading every invitation,
role change and departure again. A projection keeps a current view of those
changes and records how far it has read.

## Where it fits

Projections belongs to the [Record domain](../../docs/architecture/areas.md#record).
Its [main package](main/README.md) provides the table definitions, the worker
that applies changes and the queries that read them.
[Pagination](pagination/README.md) keeps the next page tied to the same
list and saved position.
The [Connections folder](connections/README.md) holds the
[profile index](connections/profiles/README.md). It lists each member's
saved tool accounts in creation order.
The [Conversations folder](conversations/README.md) reads
[member lists](conversations/list/README.md) and indexes
[unfinished side conversations](conversations/children/README.md) for recovery.
The [Tools folder](tools/README.md) holds the [add-on request list](tools/addons/README.md)
and the [catalogue rows](tools/catalogue/README.md) that feed the organisation register.
The [Memory folder](memory/README.md) contains the
[installation review](memory/installation/README.md). It checks the review
saved when the installation first made its own tools available.

[Ops](../../apps/ops/src/worker.ts) runs the worker. It reads the event log
in NATS JetStream through [Event Store](../event-store/README.md) and updates
PostgreSQL. The log is the source of truth. Operators can rebuild the tables
by reading those events again. [Server](../../apps/server/README.md) checks
current access before returning private data from a table.

```mermaid
flowchart LR
  log["NATS JetStream<br/>event log"] -->|saved changes| ops["Ops workers"]
  ops -.->|run updates| main["Main projections"]
  ops -.->|run profile index| profiles["Connection profiles"]
  main -.->|check built-in tools| review["Memory installation review"]
  main -->|tables and progress| db["PostgreSQL"]
  profiles -->|identifiers and positions| db
  db -->|read tables| server["Server and Models"]
  db -->|page of identifiers| tools["Tool accounts"]
```

## What it is responsible for

- Build searchable views of members, conversations, files, spending and other saved changes.
- Commit table changes and the worker's position together.
- Give callers the information needed to tell whether a table has caught up.
- Rebuild a view without sending messages, changing permissions or starting assistant work.

## Processes it handles

1. **An invited person joins.** The worker applies the saved membership event.
   The next directory read can show the person as a member instead of an invitee.
2. **An update fails.** PostgreSQL discards the unfinished changes and keeps
   the last confirmed position. The worker can start from that position again.
   A missing event stops progress so the worker cannot silently skip a change.
3. **An operator rebuilds the directory.** The worker replays saved events to
   recreate the member tables. [Handlers](../handlers/README.md) manages jobs
   such as setting up an assistant separately.

## How to run or test it

Run from the repository root. The [runner tests](main/test/runner.test.ts) use
a local [NATS test server](../../scripts/fetch-nats.sh) and PGlite, an embedded
PostgreSQL database. With `PG_TEST_URL` set, they also run against a PostgreSQL
server where the test user can create and remove disposable databases.

```sh
nice -n 10 npm run typecheck -w @opencrane/projections
nice -n 10 npx vitest run libs/projections/main/test/runner.test.ts
```

Preview the words used to find a saved fact. This in-memory check returns
`workshop` and `booking` without opening a database.

```ts
import { memorySearchTerms } from '@opencrane/projections/memory';

const terms = memorySearchTerms('Workshop booking');
```

## Where to read more

- [Worker code](main/src/runner.ts) shows where progress is saved.
- [PostgreSQL example](main/README.robot.md#postgresql-runner-example) shows how to update member tables.
- [Why JetStream keeps the event log](../../docs/adr/0001-event-store-nats-jetstream.md) explains replay.
