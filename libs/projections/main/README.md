# libs/projections

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Projections

**Showing saved activity**

Save a change → **Update the reading tables** → Check access and display

## What this is

Opening a chat or member list would be slow if every past change had to be read first. This
library turns saved history into tables that screens can load quickly. The original event
log remains the record of what happened.

## Where it fits

Background workers keep the tables current, and the server reads them and checks access
before returning private information.

```mermaid
flowchart LR
  ops["apps/ops<br/>background workers"] -.->|resumes live reads and updates tables| projections["libs/projections<br/>read tables"]
  server["apps/server<br/>back end"] -.->|reads facts and checks their sources| projections
  models["libs/models<br/>AI access rules"] -.->|checks budget tables, decisions and routines| projections
  projections -.-> attempts["Observability<br/>Handler attempts"]
  projections -.-> store["libs/event-store<br/>saved event log"]
  projections -.->|checks event and built-in Memory definitions| events["libs/events<br/>event definitions"]
  projections -->|reads and writes tables through small connection pools| pg["PostgreSQL<br/>content database"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Did the whole update succeed?"} -->|Yes| yesPath["Save the table and position"]
  decision -->|No| noPath["Leave the event to retry"]
```

- A table change and the worker's position are saved together, so a failed update can be
  tried again.
- Live workers can resume an interrupted read, but a missing event stops them. A manual
  rebuild stops on either problem.
- Forgotten memory facts and their dependent copies are hidden before any of their text is
  opened.
- Rebuilding restores tables without sending messages, changing permissions or starting
  work. Conversation, memory and routine rebuilds require readers and workers to stop first.
- The optional private tool-instance worker does not yet run in the normal stack.

<details>
<summary>Technical details</summary>

Build and read rebuildable PostgreSQL tables from events.
A [read table](../../../GLOSSARY.md#read-table-projection) is a copy arranged so
screens can load data quickly. This library builds tables for people, chats,
files, computers, tools, personal tool choices, spending, routines and memory.
The [catalogue](../tools/register/src/mcp-catalogue.ts) converts
[saved rows](../tools/catalogue/README.md) to checked counts and status details for
the [organisation register](../../protocol/tools/register/README.md).
The [instance reader](../tools/instances/src/mcp-instances.ts) follows a personal tool server
from the request to start it through to its last worker report.
The saved event log remains the record of what happened.

This package builds the read tables in the [Projections domain](../README.md).
It belongs to the event core.
[apps/ops](../../../apps/ops/README.md) runs its workers;
[apps/server](../../../apps/server/README.md) reads its tables.
It reads saved events, checks their definitions and stores the results in PostgreSQL.
Callers check access before returning private data.
The runner uses [handler recording](../../observability/handlers/README.md)
to log an attempt and track how long it takes.
When rebuilding a tool policy, use the
[Memory review](../memory/installation/README.md) to check the exact
tool definitions supplied by this installation.

The conversations worker runs the [child request index](../conversations/children/README.md)
alongside the feed. Each keeps its own progress. The [list reader](../conversations/list/README.md)
uses participation and activity rows from the feed.
The catalogue worker runs the [personal profile index](../connections/profiles/README.md)
and the [add-on request list](../tools/addons/README.md).
The runner keeps a separate position for each.

Import each reader from the module that maintains its table. For example, use
[`@opencrane/projections-people-members`](../people/members/src/members.ts) for membership and
[`@opencrane/projections/runner`](src/runner.ts) to apply changes. A reader can load
its own table without loading unrelated database adapters and rebuild commands.

</details>

## What it is responsible for

- Prepare [spending tables](../budgets/README.md) and compare them with a fresh replay.
- List [teams and assistants](../models/access/src/model-access.ts) for the access and spending editors.
  The caller checks whether a listed resource is still available.
- Turn saved events into tables and keep each worker's saved position with its changes.
- Share the database through two-connection pools, unless a caller supplies its own limit.
- Keep membership, participation and [grant history](../../events/grants/README.md).
- Index saved chat records with coverage counts for call checks.
- Read [posted messages](../../events/conversations/turns/src/messages.ts) into chat history.
- Keep activity, files and each person's private list choices.
  Keep checks used to share files out of the message list, including rows saved by older workers.
- Show the catalogue entry, remote host or short image digest. Keep private URL paths hidden.
- Keep tool reviews, publication records and provider choices separate from permission to act.
  Rebuild [startup restrictions](../../events/tools/credentials/README.md) from the registration.
  Accept installation review only for the exact built-in Memory tool definitions.
- Tell member and provider reviews whether a silo has any saved routines.
  Check that the table is up to date before reporting that there are none.
- Keep spending records as integer euro cents.
- Build a safe organisation history without copying private text or credentials.
- Project readable conversations and keep memory keys separate from searchable text.
- Index words and full hyphenated identifiers in saved facts. Count the links to earlier facts so
  Recall can detect an incomplete set after a rebuild.
- Hide forgotten memory facts and dependent copies before opening their text.
- Rebuild tables without sending messages, changing permissions or starting work.

Not built yet:

- Run the optional private tool-instance worker in the normal stack.

## Processes it handles

1. **A change is saved.** A worker reads the event and updates the matching tables.
   The table changes and worker position commit together, so a failed update leaves
   the event available to try again. Live workers can resume an interrupted read.
   A missing event stops the worker. A manual rebuild stops on either problem.
2. **A person opens a chat.** The server reads the newest visible messages and can
   request older pages. The tables preserve participation and closing records;
   the server checks current access before returning them.
3. **A memory fact is forgotten.** The worker hides it and its dependent copies from
   search. Rebuilding checks those saved deletion records before decrypting any text.
4. **An operator rebuilds data.** Replay reads saved events and restores the tables.
   Conversation, memory and routine rebuilds require readers and workers to stop first.
   Rebuilding never repeats outside actions.

## How to run or test it

Run these commands from the repository root. Focused tests need the local NATS test server;
[README.robot.md](README.robot.md#test-dependencies) explains database setup.

```sh
nice -n 10 npm run typecheck -w libs/projections/main
sh scripts/fetch-nats.sh
nice -n 10 npx vitest run libs/projections/main/test --maxWorkers=2
```

With an initialised `ProjectionRunner` named `runner`, fill the member tables:

```ts
import { members } from '@opencrane/projections-people-members';

await runner.initialise(members);
await runner.run(members);
```

The [complete example](README.robot.md) shows how to connect and close the services.
The connection helper also accepts a pool size for callers that run more work at once.

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [README.robot.md](README.robot.md): table contracts, settings, recovery and tests.
- [Event store](../../event-store/README.md): saved events used to build tables.
- [Background workers](../../../apps/ops/README.md): running workers and replay commands.
- [Why NATS holds the event log](../../../docs/adr/0001-event-store-nats-jetstream.md).
- [Glossary](../../../GLOSSARY.md): plain meanings of shared terms.
