# Earlier conversation exchanges

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Earlier conversation exchanges

**Preparing an assistant's reply**

Server checks chat access → **Choose the earlier exchanges** → Prepare the assistant's turn

## What this is

An assistant needs earlier messages to understand a follow-up question, but it should
receive only the history allowed for that chat. The Context library picks complete
exchanges, each made of a member's message and the finished replies to it. A turn without a
usable answer adds only its time and outcome.

## Where it fits

[Server](../../../apps/server/src/chat/turns/bridge-conversation.ts) starts a turn
after checking access. [Turn history](../main/src/turns/history/turn-context.ts)
chooses the private or shared reader. The reader works from the events it
receives in order. It never opens a database or connects to the event store.

```mermaid
flowchart LR
  server["Server"] -.-> turn["Conversations · turn history"]
  turn -.-> private["Private exchanges"]
  turn -.-> shared["Shared exchanges"]
  private -.-> exchanges["Selected exchanges"]
  shared -.-> exchanges
  exchanges -.-> words["Events · saved conversation text"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is this a private session?"} -->|Yes| yesPath["Use the requester's exchanges"]
  decision -->|No| noPath["Use exchanges before first start"]
```

- In a private session, only the requester's earlier messages are selected, and replies from
  turns that used Memory are left out.
- In a shared discussion, history stops at the first saved start of the turn, so a retry
  sees the same earlier exchanges.
- When space is limited, the newest complete exchanges are kept and the omitted ones are
  counted.
- If a second question arrives before the first reply, that reply still belongs to the first
  question in a private session.

## What it is responsible for

- In a private session, select only the requester's earlier messages.
  Exclude replies from turns that used Memory.
- In a shared discussion, select text and Markdown exchanges up to the
  first saved start of this turn. A retry uses the same cut-off.
- Keep the newest complete exchanges that fit and count those omitted.

## Processes it handles

A member can ask a second question before the first reply arrives. In a
private session, the first reply still belongs to the earlier question.
In a shared discussion, an answer that arrives after the current turn
started cannot change what the assistant saw on the first attempt.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/conversations-context
nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/context/test/
```

Pass the ordered history and current message for a private conversation
after checking that the requester can read it.

```ts
import { privateContext } from '@opencrane/conversations-context/private';

const earlier = privateContext(rows, message, requesterId);
```

## Where to read more

See the [readers](src/README.md), [examples](test/README.md) and
[selection rules](README.robot.md). The [Conversations guide](../README.md)
explains how Server loads the history.
