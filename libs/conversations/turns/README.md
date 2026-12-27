# Stopping a turn

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Stopping a turn

**Stopping an assistant turn**

Finish the active save → **Save the Stop request** → Handle later reports

## What this is

A late Computer reply can arrive after someone presses Stop or asks a new question. This
library makes later reports wait until the Stop request has been handled. It also checks
which turn a saved event ended, so a completion for an earlier question does not end the new
turn.

## Where it fits

[Conversations](../README.md) saves a member's Stop request.
[Server](../../../apps/server/src/chat/reports/reports.ts) saves reports from a Computer.
Server and [Computers](../../computers/lifecycle/README.md) recognise the
same permanent refusal when a turn cannot start or a report is invalid.
Both writers use the same ordering within one process. Different chats can make
progress independently.

[Models](../../models/main/README.md) checks whether a turn has ended before a
tool approval, a Memory read or a decision to stop spending. The caller supplies
an event it has already read. This check needs no service connection or database.

```mermaid
flowchart LR
  writer["Conversations · Stop"] -.-> queue["Write order"]
  server["Server · incoming reports"] -.-> queue
  server -.-> session["Assistant session checks"]
  session -.-> events
  models["Models and spending"] -.-> turn["Turn endings"]
  turn -.-> events["Events · messages and stop requests"]
  turn -.-> reports["Computer reports · completion and failure"]
```

### Business logic

- The write order applies within one process and is separate for each chat.
- Callers may act on a saved Stop request before the Computer confirms it, but they must
  still check that the conversation is open and the member has access.

## What it is responsible for

- Check that a report belongs in a chat with an assistant. A conversation
  between colleagues cannot accept an assistant reply.
- Let a report already being saved finish. Hold later reports until Stop finishes.
- Release waiting writers even if the earlier attempt fails.
- Match the turn named in a completion, failure or Stop request.
- Reject an end record that cannot identify its turn.
- Leave approval and spending decisions to the caller.

## Processes it handles

When a report arrives just after Stop, it waits until the request has been
handled. Another member can still stop a reply in a different chat.

If a member asks to stop a turn, callers can act on the saved request
without waiting for the Computer to report that it has stopped. Callers
must still check whether the conversation is open and the member has access.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/conversations-turns
nice -n 10 npx vitest run libs/conversations/turns/test/ libs/tools/approval-withdrawal/test/approval-turn.test.ts
```

After reading an event from the right conversation, check it against the
turn named in the approval request.

```ts
import { closesDecisionTurn } from '@opencrane/conversations-turns';

const ended = closesDecisionTurn(event, request.turnId);
```

## Where to read more

See [the implementation](src/README.md), [priority examples](test/README.md), [the exact checks](README.robot.md)
and [the conversation event catalogue](../../../docs/architecture/events.md).
