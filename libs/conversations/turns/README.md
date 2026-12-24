# Turn endings

## What this is

Check whether a saved event ended a particular assistant turn.

A late reply can arrive after someone has already asked a new question.
A completion for the earlier question must leave the new turn alone.

## Where it fits

[Conversations](../README.md) owns the order of messages and replies.
[Models](../../models/main/README.md) uses the same check before a tool
approval, a Memory read or a decision to stop spending. The caller supplies
an event it has already read. No service connection or database is needed.

```mermaid
flowchart LR
  models["Models and spending"] -.-> turn["Turn endings"]
  turn -.-> events["Events · messages and stop requests"]
  turn -.-> reports["Computer reports · completion and failure"]
```

## What it is responsible for

- Match the turn named in a completion, failure or Stop request.
- Reject an end record that cannot identify its turn.
- Leave approval and spending decisions to the caller.

## Processes it handles

If a member asks to stop a turn, callers can act on the saved request
without waiting for the Computer to report that it has stopped. Callers
must still check whether the conversation is open and the member has access.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/conversations-turns
nice -n 10 npx vitest run libs/models/main/test/approval-turn.test.ts
```

After reading an event from the right conversation, check it against the
turn named in the approval request.

```ts
import { closesDecisionTurn } from '@opencrane/conversations-turns';

const ended = closesDecisionTurn(event, request.turnId);
```

## Where to read more

See [the implementation](src/README.md), [the exact checks](README.robot.md)
and [the conversation event catalogue](../../../docs/architecture/events.md).
