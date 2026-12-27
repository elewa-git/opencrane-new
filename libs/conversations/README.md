# Conversations

## What this is

Conversations decides what belongs in a chat and who may see it.
A member can ask the same assistant a follow-up question in private or
invite others into a shared discussion. The assistant needs the right
history for each conversation.

## Where it fits

[Conversations](../../docs/architecture/areas.md#conversations) runs inside
the [server](../../apps/server/src/chat/routes.ts). [Chat commands](commands/README.md)
check whether a request contains the right fields. The [main package](main/README.md)
checks participation and saves messages.
[Preferences](preferences/README.md) keeps a member's archive and read choices separate from the chat. [Context](context/README.md) selects
the earlier exchanges an assistant may receive.
Server sends the work to the [assistant computer](../../apps/computer/README.md)
and receives its replies. [Frames](frames/README.md) identifies the type
of each incoming message without discarding any fields.
[Reports](reports/README.md) checks the message and selects the fields to save.
[Turns](turns/README.md) orders Stop requests
and reports. It also checks whether a saved event ended a particular turn.

[Event Store](../event-store/README.md) saves the chat history in NATS
JetStream. Conversations uses PostgreSQL to find older changes quickly.
It checks those results against the events, so the tables can be rebuilt
without changing who can read a chat.
For private sessions with a group assistant, [People](../people/README.md)
checks group membership and [Authz](../authz/README.md) checks permission
to use the assistant.

```mermaid
flowchart LR
  server["apps/server<br/>messages and replies"] -.-> chats["libs/conversations<br/>participation and history"]
  chats -.-> store["libs/event-store<br/>saved chat changes"]
  store -->|saves and reads messages| log["NATS JetStream<br/>event history"]
  chats -->|looks up earlier joins| db["PostgreSQL<br/>conversation tables"]
  chats -.-> models["libs/models<br/>memory access checks"]
  chats -.-> people["libs/people<br/>initial joins and group membership"]
  chats -.-> authz["libs/authz<br/>assistant permissions"]
```

## What it is responsible for

- Check who may invite someone, remove a participant or close the chat.
- Find the first message a participant may see after joining a chat.
- Keep each member's private chats separate when they use the same group assistant.
- Recognise a repeated message or Stop request.
- Select earlier exchanges separately for private and shared sessions.
- Let a member stop a reply without delaying another chat.

## Processes it handles

1. **A message appears to have gone missing.** The member retries the same
   request. Matching text, attachments and sender recover the saved result.
   Reusing that request identifier for different text causes a conflict.
2. **Someone rejoins a group chat.** Their new period of access starts with
   the new join. The server cannot use the old membership to show earlier
   messages.
3. **A member presses Stop.** A write already in progress finishes first.
   The Stop request then takes priority over waiting reports in that chat.
   Other conversations can keep saving messages.

## How to run or test it

Run from the repository root. The [private history tests](context/test/private-context.test.ts)
and [Stop tests](turns/test/write-priority.test.ts) exercise these
rules without starting an assistant.

```sh
nice -n 10 npm run typecheck -w @opencrane/conversations
nice -n 10 npx vitest run libs/conversations/context/test/private-context.test.ts libs/conversations/turns/test/write-priority.test.ts
```

Use [Protocol](../protocol/conversations/list/README.md) to prepare a search for
recent conversations about a launch. The default
section is `recent` and the first page asks for up to 20 results.

```ts
import { conversationListQuery } from '@opencrane/protocol-conversations-list/query';

const search = conversationListQuery.parse({ q: 'launch' });
```

## Where to read more

- The [server chat guide](../../apps/server/src/chat/README.md) covers live updates and replies.
- [Participation and message rules](main/README.robot.md) explain which history is visible.
- [Why JetStream keeps the event log](../../docs/adr/0001-event-store-nats-jetstream.md) explains recovery.
