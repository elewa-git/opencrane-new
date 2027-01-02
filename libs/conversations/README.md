# Conversations

[OpenCrane](../../README.md) › [Libraries](../README.md) › Conversations

**Chatting with an assistant**

Send a message → **Check access before saving** → Select the history to share

## What this is

A member might ask an assistant something in private, then invite colleagues into a shared
discussion. Each chat needs its own history and its own audience. This step decides who can
see which messages and what the assistant receives.

## Where it fits

Server uses these decisions to save messages, pass work to the assistant's computer and
handle its replies.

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

### Business logic

```mermaid
flowchart TD
  decision{"Does a reused identifier have the same text?"} -->|Yes| yesPath["Look for the saved result"]
  decision -->|No| noPath["Report a conflict"]
```

- Someone who rejoins a group chat starts a new period of access, and the old membership
  cannot reveal earlier messages.
- Retrying the same message recovers the saved result, while reusing its identifier for
  different text causes a conflict.
- Stop waits for a write already in progress, then goes ahead of waiting reports in that
  chat while other chats carry on.

<details>
<summary>Technical details</summary>

[Conversations](../../docs/architecture/areas.md#conversations) runs inside
the [server](../../apps/server/src/chat/routes.ts). [Chat commands](commands/README.md)
check whether a request contains the right fields. [Participation](participation/README.md)
checks membership and permission, [Groups](groups/README.md) checks group and participant
changes and [Closure](closure/README.md) checks and saves chat closure.
[Writes](writes/README.md) saves chat commands and checks reused command ids.
[Private chat access](sessions/access/README.md) checks private sessions,
[Visible history](history/public/README.md) selects chat lists and messages and
[Main](main/README.md) supplies assistant creation, colleague, welcome and saved command
lookups. [Preferences](preferences/README.md) keeps a member's archive and read choices
separate from the chat. [Context](context/README.md) and
[Turn history and replies](history/replies/README.md) select the earlier exchanges an
assistant may receive. [Bridge](bridge/README.md) and
[Turn admission](admission/main/README.md) prepare and admit assistant turns.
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

</details>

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
- [Participation and access](participation/README.md) checks membership and chat permission.
- [Visible conversation history](history/public/README.md) selects permitted chat lists and messages.
- [Saving chat commands](writes/README.md) saves messages and checks repeated command ids.
- [Main lookups](main/README.md) covers assistant creation, colleague, welcome and saved command lookups.
- [Why JetStream keeps the event log](../../docs/adr/0001-event-store-nats-jetstream.md) explains recovery.
