# Memory

## What this is

Memory keeps facts a person or assistant may use again. A fact belongs to a person,
a group or an assistant's notes. That collection is called a scope. Two people in
the same chat can have different rights to the same fact.

## Where it fits

[Web](../../apps/web/src/app/features/memory/README.md) shows the current
person's scopes. [Server](../../apps/server/src/memory/README.md) checks
the session and asks [Memory access](main/README.md) who can use each scope.
[Memory history](history/README.md) reads the permitted page and checks
the links back to chat. [Memory changes](changes/README.md) saves, corrects
and hides facts. It can find the original receipt if a reply goes missing.
[Recall](recall/README.md) checks the facts behind the page an assistant receives.
All four packages run inside Server. They use its connections to NATS
JetStream, PostgreSQL and OpenFGA.

```mermaid
flowchart LR
  web["Memory panel"] -->|requests facts| server["Server"]
  server -->|checks the scope| access["Memory access"]
  server -->|requests a page or fact| history["Memory history"]
  server -->|checks a write or retry| changes["Memory changes"]
  server -->|private turn or Recall page| recall["Recall"]
  recall -->|checks private keys| isolation["Isolation"]
  recall -->|records returned revisions| log
  recall -->|checks the page position| history
  recall -->|reads links between revisions| tables
  changes -->|reads maintenance settings| tables
  changes -->|checks the signed page| recall
  changes -->|checks source messages| history
  changes -->|saves changes and checks retries| log
  history -->|checks source messages| conversations["Conversations"]
  history -->|reads saved facts| tables
  access -->|reads saved changes| log["Event Store"]
  access -->|looks up groups and assistants| tables["Projections"]
  access -->|reports fixed reasons and timings| logs["Structured logs"]
  access -->|checks membership| people["People"]
  access -->|checks grants| authz["Permission"]
```

## What it is responsible for

- Identify whose facts a request concerns before returning private content.
- Check current ownership, membership and grants for the operation.
- Check which revisions an assistant received before it can refer to them later.
- Keep separate checks for a fact and the conversation it came from.

## Processes it handles

1. **A member opens a group fact.** Server asks the [main package](main/README.md)
   to resolve the scope and check membership. A group name or a remembered link
   gives no access on its own.
2. **A member follows a source.** The [source reader](history/src/message-source.ts)
   checks the conversation separately. The member can still read an authorised
   fact when its source link is hidden.
3. **A member changes a fact.** The [command handlers](changes/src/README.md)
   check current rights and the saved revision. A successful change goes to
   the event log. The read tables can be rebuilt from those events.

## How to run or test it

From the repository root, check the packages and run the Server integration tests.
The [test guide](main/README.robot.md) lists the services they use.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory
nice -n 10 npm run typecheck -w @opencrane/memory-history
nice -n 10 npm run typecheck -w @opencrane/memory-changes
nice -n 10 npm test -- apps/server/test/memory.test.ts
```

## Where to read more

- [Main package](main/README.md) explains permissions and safe operation logs.
- [History](history/README.md) explains search, paging and links to messages.
- [Recall](recall/README.md) explains which facts may support a later change.
- [Changes](changes/README.md) explains write limits, recovery and maintenance settings.
- [Memory contracts](../protocol/main/src/memory/README.md) describe the replies Web checks.
- [Domain map](../../docs/architecture/areas.md) shows where history, changes and Recall fit.
- [Implementation guide](README.robot.md) records the current packages and callers.
