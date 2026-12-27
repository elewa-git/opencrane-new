# Conversations

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Main

**Chatting with people and assistants**

Member sends a message → **Check access and save it** → Prepare the assistant's turn

## What this is

People need their messages to survive a lost connection and to reach only those allowed to
read them. This part of OpenCrane saves chat messages and decides which history a person or
assistant can use. Two people can share an assistant, for example, while their private
messages stay separate.

## Where it fits

```mermaid
flowchart LR
  server["apps/server<br/>chat requests"] -.-> chat["libs/conversations/main<br/>participants and messages"]
  chat -.-> store["libs/event-store<br/>saved chat history"]
  chat -->|reads messages, changes and open requests| db["PostgreSQL<br/>conversation read tables"]
  chat -.-> memory["libs/memory/recorded-facts<br/>facts used during turns"]
  chat -.-> spending["libs/models and libs/budgets/stops<br/>call limits and turn stops"]
  chat -.-> auth["libs/authz<br/>assistant permissions"]
  chat -.-> people["libs/people<br/>group membership"]
```

### Business logic

- Repeating an unchanged request can recover its original result, while changing the message
  under the same request causes a conflict.
- Stop waits for the current write to finish and then goes next in that chat, while other
  chats carry on.
- A member who can no longer spend may still open their private chat and stop a reply if
  they keep access to the group assistant, but they cannot send another message at the
  group's expense.
- Sharing an answer from a side chat needs confirmation within ten minutes, and a change of
  audience requires another review.

<details>
<summary>Technical details</summary>

[Server's chat routes](../../../apps/server/src/chat/routes.ts) check the signed-in
member and ask [Conversations](../README.md) to save the message.
Both use [the same request checks](../commands/README.md) for new chats,
posts and requests to stop a turn.
For an assistant turn, [Server](../../../apps/server/src/chat/turns/bridge-conversation.ts)
sends the [permitted history](src/turns/history/turn-context.ts) from [Context](../context/README.md),
[message and files](src/turns/messages/bridge-input.ts) to the [Computer](../../../apps/computer/README.md).
[Frames](../frames/README.md) identifies each reply so Server can validate it.
Server keeps private text until the saved turn matches the connection and Computer.
Before a start, [turn admission](src/turns/admission.ts) checks the request,
the payer and whether an assistant may still use the selected thread.
[Computers](../../computers/lifecycle/src/turns.ts) records the start or closure.
[Reports](../reports/README.md) checks the Computer message and
[selects](../reports/src/computer-report.ts) the fields to save.
[Server](../../../apps/server/src/chat/reports/reports.ts) checks the turn,
publishes files and saves the event.
[Text checks](../../events/fields/README.md) keep messages and reports readable on replay.

[Event Store](../../event-store/README.md) saves chat events in NATS JetStream.
[Ops](../../../apps/ops/src/worker.ts) can rebuild the PostgreSQL tables from them.
Conversations uses the database connection supplied by Server to find older joins,
removals and closures. It checks the original events before using those results.
People identifies the participants listed when the chat began.
[Memory](../../memory/recorded-facts/README.md) rebuilds the list of facts an assistant
received during a turn. The chat summary keeps their revisions without the text.
[Models](../../models/README.md) checks spending limits when an assistant asks to use a model.
[Budget stops](../../budgets/stops/README.md) checks for a stop before the same turn starts again.

When chat opens, [the context reader](src/sessions/context.ts) finds the member's
assistant in PostgreSQL and checks access in OpenFGA before showing it.

[Starting a chat](src/sessions/session-creation.ts) requires access to the assistant.
A group assistant needs its saved payer even on a retry. For a private chat
with a group assistant, Conversations checks who started it before reopening it.
[People](../../people/README.md) checks membership.
[Authz](../../authz/README.md) checks permission to use the assistant in OpenFGA.

</details>

## What it is responsible for

- Check [group filters and membership](src/participation/groups.ts) before a
  chat starts. Account and desktop control use the same saved joins.
- Check who may join, leave or close a chat.
- Start each [page](src/turns/history/rows.ts) at the earliest message the reader may see.
  [Server](../../../apps/server/src/chat/live/history.ts) discards it if membership changes during the read.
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
   [Stop goes next](../turns/README.md) in that chat. Other chats can carry on.
4. **A computer reconnects after a budget refusal.** Server checks the saved turn ending.
   Conversations restores a missing refusal without reserving money or running the turn.
5. **The member loses permission to spend.** If they still have access to the
   group assistant, they can open their private chat and stop a reply already
   under way. They cannot send another message at the group's expense.
6. **A member archives a chat.** [Preferences](../preferences/README.md)
   checks the current membership and saves that person's choice. A retry
   after a lost reply can return the original result. Leaving and rejoining
   starts a fresh set of choices.
7. **A member shares an answer from a side chat.** The
   [Server route](../../../apps/server/src/chat/commands/publications.ts) checks the
   signed-in member. [Conversations](src/turns/children/publications.ts)
   shows who will see the text and gives the member ten minutes to confirm.
   If the audience changes, the person must review the answer again.

## How to run or test it

From the repository root, install NATS for the [chat summary test](../../../apps/server/test/conversations/summary/chat-summary.test.ts)
with [`sh scripts/fetch-nats.sh`](../../../scripts/fetch-nats.sh).

```sh
nice -n 10 npm run typecheck -w libs/conversations/main
nice -n 10 npx vitest run libs/conversations/context/test/private-context.test.ts libs/conversations/turns/test/write-priority.test.ts
nice -n 10 npx vitest run apps/server/test/conversations/summary/chat-summary.test.ts
```

The [publication tests](../../../apps/server/test/conversations/children/delivery/child-publication.test.ts)
also need PostgreSQL and OpenFGA. They check a repeated request after a lost
reply and a change of access while the person reviews their answer.
They use the [review checks](src/turns/children/publication.validators.ts)
to read the signed details before testing a change of conversation or turn.

Keep internal routine sessions out of public chat requests. Server still checks
the member's access to each conversation.

```ts
import { isPublicChatId } from '@opencrane/conversations/public-id';

const publicId = isPublicChatId('team-chat');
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
