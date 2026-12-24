# Conversations

## What this is

Save chat messages and decide which history a person or assistant can use.
A person who leaves a group chat and rejoins starts a new period of access.
Two people can also use the same assistant without sharing their private messages.

## Where it fits

[Conversations](../README.md) runs inside [Server](../../../apps/server/src/main.ts).
The [chat routes](../../../apps/server/src/chat/routes.ts) check the signed-in
member and call Conversations to save a message. If a reply needs an assistant,
[Conversations](src/turns/history/turn-context.ts) chooses the permitted history.
[Server](../../../apps/server/src/chat/bridge-conversation.ts) sends the history and the
[next message and files](src/turns/messages/bridge-input.ts) to the [computer](../../../apps/computer/README.md).
When a message comes back, [Conversations](src/turns/computer-frame.ts)
checks its type. Server uses that type to choose the full check for the message.
Before showing a private reply, Server asks Conversations to match the
saved turn to this connection and computer. The reply text stays in Server.
Before a start, [turn admission](src/turns/admission.ts) checks the request,
the payer and whether an assistant may still use the selected thread.
[Computers](../../computers/lifecycle/src/turns.ts) records the start or closure.
[Conversations](src/turns/computer-report.ts) checks [Computer reports](../../events/conversations/reports/README.md) and selects the
fields for the saved event. [Server](../../../apps/server/src/chat/reports.ts)
checks the turn, publishes files and saves the event.
[Text checks](../../events/fields/README.md) keep messages and reports readable on replay.

[Event Store](../../event-store/README.md) saves chat events in NATS JetStream.
[Ops](../../../apps/ops/src/worker.ts) can rebuild the PostgreSQL tables from them.
Conversations uses the database connection supplied by Server to find older joins,
removals and closures. It checks the original events before using those results.
People identifies the participants listed when the chat began.
[Memory](../../memory/main/README.md) rebuilds the list of facts an assistant
received during a turn. The chat summary keeps their revisions without the text.
[Models](../../models/README.md) checks spending limits when an assistant asks to use a model.

When chat opens, [the context reader](src/sessions/context.ts) finds the member's
assistant in PostgreSQL and checks access in OpenFGA before showing it.

Before opening a [chat with an assistant](src/sessions/session-creation.ts),
Conversations checks that the member can use it. A group assistant requires
the saved paying group, even on a retry. When a member returns to a private
chat with that group assistant, Conversations checks who started it.
[People](../../people/README.md) checks membership.
[Authz](../../authz/README.md) checks permission to use the assistant in OpenFGA.

```mermaid
flowchart LR
  server["apps/server<br/>chat requests"] -.-> chat["libs/conversations/main<br/>participants and messages"]
  chat -.-> store["libs/event-store<br/>saved chat history"]
  chat -->|reads messages, changes and open requests| db["PostgreSQL<br/>conversation read tables"]
  chat -.-> memory["libs/memory<br/>facts used during turns"]
  chat -.-> models["libs/models<br/>spending limits"]
  chat -.-> auth["libs/authz<br/>assistant permissions"]
  chat -.-> people["libs/people<br/>group membership"]
```

## What it is responsible for

- Check the group a member reviewed before starting a chat. Account and desktop
  control use the same saved joins.
- Check who may join, leave or close a chat. Find the earliest history each person may see.
- Load a [page of messages](src/turns/history/rows.ts) from that point.
  [Server](../../../apps/server/src/chat/history.ts) checks access again
  before sharing the text. A new join during the read makes the old page unusable.
- Check [which models a person can use and who can pay](src/sessions/personal-chat.ts).
- Check each colleague before listing them as someone to contact.
- Keep each person's archive and read choices separate for each time they join.
- Check who can read, stop or continue a private session with a group assistant.
- Save a conversation, a message or a Stop request once, including after a lost reply.
- Select the fields people may see in a chat and the earlier exchanges an assistant may use.
- Save a side conversation and its first input. Check access again before activation.
- Share only the reviewed text from a side conversation with the original chat.
- Resume unfinished requests after an interruption using the original message and participants.
- Check the model and computer before asking Models to record a side chat's spending limit.
- Check the signed-in member and their permission to read or post in the requested chat.
- Check that a conversation includes an assistant before accepting a turn or report.
- Check the saved request, payer and computer before allowing a start.
- Identify [unfinished work after closure](src/turns/history/closure-history.ts).
- Reuse the tools offered for a message when the computer needs the same message again.
- Keep each assistant thread with its original requester and conversation.
- List chats using visible messages and show a side chat's source only to people who may read it.
- Find saved messages and reports for retries and keep each list page tied to the same search.
- Recover a missing record when a spending limit prevented a turn from starting.

## Processes it handles

1. **Someone sends a message and loses the reply.** They send the same request again.
   Conversations checks the sender, text and attachments before returning the original
   result. Changing the message under the same request ID causes a conflict.
2. **A member asks an assistant a follow-up question.** Server selects the type of
   session. In a private session, Conversations selects that member's earlier
   messages and excludes assistant replies from turns that used Memory.
   If the [turn input](src/turns/history/initial-reply.ts) is too large, Server withholds the pass.
3. **The member presses Stop while a reply is arriving.** The current write finishes.
   Stop goes ahead of waiting reports in that conversation. Other chats can carry on.
4. **A computer reconnects after a budget refusal.** Server checks the saved turn ending.
   Conversations restores a missing refusal without reserving money or running the turn.
5. **The member loses permission to spend.** If they still have access to the
   group assistant, they can open their private chat and stop a reply already
   under way. They cannot send another message at the group's expense.
6. **A member archives a chat.** [Conversations](src/turns/history/state.ts)
   checks the current membership and saves that person's choice. A retry
   after a lost reply can return the original result. Leaving and rejoining
   starts a fresh set of choices.
7. **A member shares an answer from a side chat.** The
   [Server route](../../../apps/server/src/chat/publications.ts) checks the
   signed-in member. [Conversations](src/turns/children/publications.ts)
   shows who will see the text and gives the member ten minutes to confirm.
   If the audience changes, the person must review the answer again.

## How to run or test it

Run from the repository root. The first two commands need only the installed
workspace. The [chat summary test](../../../apps/server/test/conversations/summary/chat-summary.test.ts)
starts a local NATS server. Install its binary with
[`sh scripts/fetch-nats.sh`](../../../scripts/fetch-nats.sh) first.

```sh
nice -n 10 npm run typecheck -w libs/conversations/main
nice -n 10 npx vitest run apps/server/test/private-context.test.ts apps/server/test/write-priority.test.ts
nice -n 10 npx vitest run apps/server/test/conversations/summary/chat-summary.test.ts
```

The [publication tests](../../../apps/server/test/conversations/children/delivery/child-publication.test.ts)
also need PostgreSQL and OpenFGA. They check a repeated request after a lost
reply and a change of access while the person reviews their answer.
They use the [review checks](src/turns/children/publication.validators.ts)
to read the signed details before testing a change of conversation or turn.

Check a request to list the first ten archived conversations.

```ts
import { conversationListQuery } from '@opencrane/conversations';

const page = conversationListQuery.parse({ section: 'archived', limit: 10 });
```

## Folders

- [Participation](src/participation/README.md) checks access, invitations and closure.
- [Sessions](src/sessions/README.md) checks private access and selects earlier exchanges.
- [Turns](src/turns/README.md) connects a message to the work that follows.

## Where to read more

- [Source guide](src/README.md) traces a message through participation, sessions and turns.
- [Server chat](../../../apps/server/src/chat/README.md) explains the requests and live updates.
- [Conversation contracts](README.robot.md) give the entry points, limits and failure cases.
- [Why NATS holds the event log](../../../docs/adr/0001-event-store-nats-jetstream.md) explains storage.
- [The domain plan](../../../docs/architecture/areas.md#conversations) describes the intended split.
