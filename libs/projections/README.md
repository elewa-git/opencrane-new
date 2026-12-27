# Projections

[OpenCrane](../../README.md) › [Libraries](../README.md) › Projections

**Keeping the member directory up to date**

Invited person joins → **Update the directory table** → Colleagues find the new member

## What this is

Opening the member directory should be quick, even after years of invitations, role changes
and departures. Projections reads those saved changes and keeps a current table that people
can browse and search. It does the same for conversations, files, spending and other
records.

## Where it fits

Background workers keep the tables current, and the server checks a person's current access
before returning private data from them.

```mermaid
flowchart LR
  log["NATS JetStream<br/>event log"] -->|saved changes| ops["Ops workers"]
  ops -.->|run updates| main["Main package<br/>shared runner and Routine tables"]
  ops -.->|choose tables| topics["Topic packages<br/>table definitions and queries"]
  ops -.->|run profile index| profiles["Connection profiles"]
  topics -.->|check built-in tools| review["Memory installation review"]
  main -->|tables and progress| db["PostgreSQL"]
  profiles -->|identifiers and positions| db
  db -->|read tables| server["Server and Models"]
  db -->|page of identifiers| tools["Tool accounts"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Were the table and position saved together?"} -->|Yes| yesPath["Continue from the new position"]
  decision -->|No| noPath["Keep the last confirmed position"]
```

- Table changes and the worker's position are saved together, so a failed update is
  discarded and can start again from the last confirmed position.
- A missing event stops progress, which prevents a change from being skipped silently.
- A table can be behind the saved history, so callers receive the information needed to tell
  whether it has caught up.
- Operators can rebuild a table from the saved events without sending messages, changing
  permissions or starting assistant work.

<details>
<summary>Technical details</summary>

Projections belongs to the [Record domain](../../docs/architecture/areas.md#record).
Its [main package](main/README.md) provides the shared database interfaces, the runner
that applies changes and the Routine read tables. Each topic package defines its own
tables and queries. The [database package](database/README.md) connects them to PostgreSQL.
The [rebuild package](rebuild/README.md) prepares separate tables from saved history
and replaces the live tables together.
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

</details>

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
import { memorySearchTerms } from '@opencrane/projections-memory-facts';

const terms = memorySearchTerms('Workshop booking');
```

## Where to read more

- [Members](people/members/README.md) covers the directory and membership history.
- [Conversations](conversations/feed/README.md) covers chat history and chat lists.
- [Memory facts](memory/facts/README.md) covers searchable facts and their revisions.
- [Tool policy](tools/policy/README.md) covers the saved records used to assess tools.
- [Model access](models/access/README.md) covers the list administrators review.
- [Budgets](budgets/README.md) covers spending records and replay checks.
- [Audit history](audit/history/README.md) covers searchable history entries.
- [Worker code](main/src/runner.ts) shows where progress is saved.
- [PostgreSQL example](main/README.robot.md#postgresql-runner-example) shows how to update member tables.
- [Why JetStream keeps the event log](../../docs/adr/0001-event-store-nats-jetstream.md) explains replay.
