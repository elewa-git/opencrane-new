# Memory

## What this is

Memory keeps facts a person or assistant may use again. A fact belongs to a person,
a group or an assistant's notes. That collection is called a scope. Two people in
the same chat can have different rights to the same fact.

## Where it fits

[Web](../../apps/web/src/app/features/memory/README.md) shows the current
person's scopes. [Server](../../apps/server/src/memory/README.md) checks
the session and asks [Memory access](main/README.md) who can use each scope.
The [request verifier](tools/README.md) checks that the agent’s tool call belongs to one turn.
Models uses [recorded facts](recorded-facts/README.md) to check whether
the facts supplied to a turn are still current.
Conversations uses the same package to rebuild what that turn received.
[Maintenance](maintenance/README.md) checks nightly settings and the spending
limit for a saved night. [Nightly history](maintenance-history/README.md)
shows earlier choices and which facts await review.
[Memory history](history/README.md) reads the permitted page and checks
the links back to chat. [Memory changes](changes/README.md) saves, corrects
and hides facts. [Write admission](write-admission/README.md) shares
capacity among members. [Command recovery](command-recovery/README.md) finds
the original receipt if a reply goes missing.
[Initial delivery](initial-delivery/README.md) prepares the first input for a private turn.
[Recall](recall/README.md) checks the facts behind each later page.
[Turn privacy](turn-privacy/README.md) checks whether those facts must be withdrawn.
[Tool writes](tool-writes/README.md) returns an assistant’s receipt only
while the original grants hold. [Agent evidence](agent-evidence/README.md) confirms which revisions
an assistant can use to support its changes.
[Change access](change-access/README.md) checks sources and confirms permission to
correct or hide a fact. These packages run inside Server. [Agent Gateway](../../apps/agent-gateway/README.md)
uses [Preparation](preparation/README.md) to check a saved night. [Ops](../../apps/ops/README.md)
runs the [cleanup job](cleanup/README.md)
after a correction or deletion. It checks that the old keys and search entries
are gone before recording completion.

```mermaid
flowchart LR
  server["apps/server<br/>requests and replies"] -.-> access["libs/memory/main<br/>scope access"]
  server -.-> tools["libs/memory/tools<br/>signed requests"]
  server -.-> history["libs/memory/history<br/>facts and sources"]
  server -.-> changes["libs/memory/changes<br/>fact changes"]
  server -.-> initial["libs/memory/initial-delivery<br/>first private input"]
  server -.-> recall["libs/memory/recall<br/>later Recall pages"]
  server -.-> privacy["libs/memory/turn-privacy<br/>withdrawal and report checks"]
  changes -.-> facts["libs/memory/recorded-facts<br/>revision checks"]
  recall -.-> facts
  initial -.-> facts
  privacy -.-> facts
  changes -.-> history
  recall -.-> history
  changes -.-> store["libs/event-store<br/>saved decisions"]
  recall -.-> store
  access -.-> store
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
nice -n 10 npm run typecheck -w @opencrane/memory-tools
nice -n 10 npm run typecheck -w @opencrane/memory-operations
nice -n 10 npm run typecheck -w @opencrane/memory-recorded-facts
nice -n 10 npm run typecheck -w @opencrane/memory-history
nice -n 10 npm run typecheck -w @opencrane/memory-initial-delivery
nice -n 10 npm run typecheck -w @opencrane/memory-change-access
nice -n 10 npm run typecheck -w @opencrane/memory-command-recovery
nice -n 10 npm run typecheck -w @opencrane/memory-write-admission
nice -n 10 npm run typecheck -w @opencrane/memory-agent-evidence
nice -n 10 npm run typecheck -w @opencrane/memory-cleanup
nice -n 10 npm run typecheck -w @opencrane/memory-maintenance
nice -n 10 npm run typecheck -w @opencrane/memory-maintenance-history
nice -n 10 npm run typecheck -w @opencrane/memory-changes
nice -n 10 npm run typecheck -w @opencrane/memory-turn-privacy
nice -n 10 npm run typecheck -w @opencrane/memory-tool-writes
nice -n 10 npm test -- apps/server/test/memory/{facts,changes,maintenance}
```

## Where to read more

- [Main package](main/README.md) explains scope ownership and permissions.
- [Operation logs](operations/README.md) report durations and reasons safe to share.
- [The request verifier](tools/README.md) checks the fields that bind a tool call to a live turn.
- [History](history/README.md) explains search, paging and links to messages.
- [Recall](recall/README.md) explains which facts may support a later change.
- [Preparation](preparation/README.md) checks the night requested by the dispatcher.
- [Change access](change-access/README.md) checks the requester, their sources and current permission.
- [Command recovery](command-recovery/README.md) tracks interrupted writes.
- [Write admission](write-admission/README.md) manages the queue and request checks.
- [Agent evidence](agent-evidence/README.md) checks the assistant’s turn and the facts it received.
- [Tool writes](tool-writes/README.md) confirms permission again before returning a receipt.
- [Cleanup](cleanup/README.md) checks key removal and the search tables.
- [Changes](changes/README.md) explains fact changes and receipts.
- [Memory contracts](../protocol/memory/README.md) describe the replies Web checks.
- [Domain map](../../docs/architecture/areas.md) shows where history, changes and Recall fit.
- [Implementation guide](README.robot.md) records the current packages and callers.
