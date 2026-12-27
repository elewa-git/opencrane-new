# Chat list checks

## What this is

Check the conversation rows that Server sends to the chat list.
A direct chat needs two different participants. An assistant session identifies
the assistant and can name the group paying for it. Web uses the kind
of assistant on that row to choose the initial mode for the next message.

## Where it fits

This [Protocol package](../../README.md) checks messages in the process
that reads them. The [chat list](../../main/src/chat.ts) also includes welcome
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
