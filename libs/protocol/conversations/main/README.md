# Chat list checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Conversation messages](../README.md) › Chat list checks

**Opening recent conversations**

Server selects the member's conversations → **Web checks each row** → Chat list opens with the right modes

## What this is

Someone opening the chat list expects to see who each conversation is with and what kind it
is. Web therefore checks that the details on each row belong together before showing it. A
direct chat, for example, must name two different people.

## Where it fits

Web checks the reply from Server, then uses each accepted row to show current and archived
conversations and to choose the initial mode for the next message.

This [Protocol package](../../README.md) checks messages in the process
that reads them. The [chat list](../../chat/directory/src/directory.ts) also includes welcome
rows and a cursor for the next page. [Web](../../../../apps/web/README.md)
uses that reply to show current and archived conversations. Reading a row
makes no call to the database, the event log or the agent gateway.

```mermaid
flowchart LR
  server["Server<br/>member access"] -->|chat list| web["Web<br/>recent conversations"]
  web -.-> defaults["Composer<br/>initial mode"]
  defaults -.-> settings["Session settings<br/>assistant kind and Memory"]
  web -.-> list["Protocol<br/>page and welcome"]
  list -.-> rows["Conversation rows<br/>participants and mode"]
  server -.->|row kind and status| rows
  rows -.-> agents["Assistant records<br/>personal or shared"]
  rows -.-> events["Conversation events<br/>ID and participant checks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do the fields fit one conversation mode?"} -->|Yes| yesPath["Web can show the row"]
  decision -->|No| noPath["The row fails validation"]
```

- A direct conversation needs two different participants, and one of them must be its
  creator.
- An assistant session identifies its assistant and can name the group paying for it.
- A row that mixes direct chat fields with assistant session fields fails validation.
- Earlier assistant sessions that never recorded a mode remain readable.
- The assistant kind suggests the initial Memory choice, and Server still checks permission
  before a turn starts.

## What it is responsible for

- Give the browser the same list of choices that the row check accepts.
- Check each row against its conversation mode.
- Require two different people, including the creator, in a direct conversation.
- Read earlier assistant sessions that did not record a mode.
- Give the [Web store](../../../../apps/web/state/conversations/session/chat-session.store.ts)
  the initial Memory choice. Server still checks permission before starting a turn.

## Processes it handles

When a member opens the chat list, Server decides which records that member may see.
Server marks each conversation so Web can tell it apart from the welcome entry.
Web checks the reply before displaying the rows. A row that mixes the fields
for a direct conversation and an assistant session fails validation.

## How to run or test it

Run at the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-conversations
nice -n 10 npx vitest run libs/protocol/conversations/main/test
```

This example checks one direct conversation.

```ts
import { chatConversationSchema } from '@opencrane/protocol-conversations/rows';

const row = {
  conversationId: 'chat_1',
  createdAt: '2026-01-01T12:00:00Z',
  createdBy: 'alice',
  mode: 'direct',
  participantIds: ['alice', 'bea'],
};
const saved = chatConversationSchema.parse(row);
```

## Where to read more

- [Checked fields](README.robot.md) describes the accepted inputs and defaults.
- [Source guide](src/README.md) links each check with its callers.
- [Examples](test/README.md) shows how to test earlier and current conversation rows.
- [Assistant records](../../../events/agents/main/README.md) defines the two kinds of assistant.
- [Conversation records](../../../events/conversations/main/README.md) describes the shared checks.
