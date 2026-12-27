# Conversations

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Main

**Chat lookups for assistants, colleagues and history**

Server checks an assistant, colleague list, welcome row or retry → **Look up permitted chat details** → Server receives verified results

## What this is

Server needs verified answers before starting an assistant chat, listing colleagues,
including a welcome chat or checking a retried command. This package provides those
three lookups for assistant creation details, active colleagues and saved command or
welcome checks. Sibling packages under [Conversations](../README.md) create sessions,
save messages, handle Stop requests and build full history pages.

## Where it fits

```mermaid
flowchart LR
  server["apps/server<br/>chat routes"] -.->|runs lookups| chat["libs/conversations/main<br/>chat lookups"]
  chat -.->|verifies saved events| store["libs/event-store<br/>saved chat history"]
  chat -->|reads assistant, welcome and chat records| db["PostgreSQL<br/>conversation read tables"]
  chat -.->|checks access| auth["libs/authz<br/>assistant and colleague permissions"]
  chat -.->|checks active members| people["libs/people<br/>group membership"]
```

### Business logic

- Permission is checked before reading an assistant record, and a request naming a different
  paying group is refused.
- Colleague lookups exclude anyone who is no longer an active member. A colleague without
  access is skipped, and an unavailable access check is reported to the caller.
- A completed welcome appears in the member's chat list with its own archive choice. The
  list waits only when an unseen change could affect the welcome row.
- Saved command lookups stay within history visible since the member joined. As the read
  table catches up, recovery returns only the caller's own message or close.

<details>
<summary>Technical details</summary>

[Server's chat routes](../../../apps/server/src/chat/routes.ts) call these lookups with the
signed-in member and the connections Server supplies.

- [Assistant creation lookup](src/sessions/session-creation.ts) checks permission in
  [Authz](../../authz/README.md) before reading the assistant record and refuses a different
  paying group.
- [Welcome list lookup](src/turns/history/list-welcome.ts) includes a completed welcome with
  its own archive choice in the member's chat list. If the welcome record is behind and an
  unseen change could affect that row, the list waits before returning.
- [History and colleague lookups](src/turns/history/reads.ts) filter joined colleagues using
  [People](../../people/README.md) to drop inactive members and [Authz](../../authz/README.md)
  to skip refused colleagues and report unavailable checks. The same module checks a saved
  command within history visible since the member joined and reads
  [Event Store](../../event-store/README.md) to recover only the caller's own message or close
  as the PostgreSQL read table catches up.

Surrounding conversation work lives in sibling packages.
[Participation](../participation/README.md) checks membership and permission,
[Private chat access](../sessions/access/README.md) checks private sessions and
[Groups](../groups/README.md) checks group and participant changes.
[Writes](../writes/README.md) saves chat commands and checks reused ids, and
[Closure](../closure/README.md) handles chat closure.
[Visible history](../history/public/README.md) builds chat lists and full history pages,
[Turn history and replies](../history/replies/README.md) and [Context](../context/README.md)
select history for replies and [History summary](../history/summary/README.md) summarises
recorded events. [Chat context](../sessions/context/README.md) and
[Personal chat setup](../sessions/personal/README.md) prepare session views and setup choices.
[Bridge](../bridge/README.md), [Turn admission](../admission/main/README.md),
[Thread checks](../admission/authority/README.md),
[Budget refusals](../admission/refusals/README.md), [Tools](../tools/README.md),
[Turns](../turns/README.md), [Frames](../frames/README.md) and [Reports](../reports/README.md)
handle assistant turns and Stop ordering. [Side conversation requests](../children/requests/README.md),
[Side conversation recovery](../children/recovery/README.md) and
[Side conversation publication](../children/publication/README.md) handle side chats.
[Commands](../commands/README.md) validates request fields and
[Preferences](../preferences/README.md) stores archive and read choices.

</details>

## What it is responsible for

- Verify assistant access and paying group through
  [assistant creation details](src/sessions/session-creation.ts).
- Return active, permitted colleagues and verify a caller's own saved command within
  visible history through [history and colleague reads](src/turns/history/reads.ts).
- Supply a completed welcome's archive choice and delay condition through the
  [welcome list lookup](src/turns/history/list-welcome.ts).

## Processes it handles

1. **Server prepares a new chat with a group assistant.** It asks the
   [assistant creation lookup](src/sessions/session-creation.ts) for the assistant details.
   The lookup checks permission first, reads the assistant and refuses a request naming a
   different paying group.
2. **A member opens the colleague picker.** Server asks [colleagues](src/turns/history/reads.ts)
   who can be listed. Anyone who is no longer an active member is dropped. A colleague
   without access is skipped, and an unavailable access check is reported back.
3. **A member opens their chat list with a welcome chat.** Server calls the
   [welcome list lookup](src/turns/history/list-welcome.ts) to include a completed welcome
   with its own archive choice. When the welcome record is behind and an unseen change
   could affect that row, the list waits before returning.
4. **A member retries a message or close as read tables lag.** Server calls
   [chatChange](src/turns/history/reads.ts) to check the saved command within history
   visible since the member joined. Recovery returns only the caller's own message or close.

## How to run or test it

From the repository root, run `typecheck` to check this lookup package. The Vitest commands
below cover surrounding packages ([Context](../context/README.md),
[Turns](../turns/README.md) and server summary flows) separately from lookup-only tests.
Install NATS for the
[chat summary test](../../../apps/server/test/conversations/summary/chat-summary.test.ts)
with [`sh scripts/fetch-nats.sh`](../../../scripts/fetch-nats.sh).

```sh
nice -n 10 npm run typecheck -w libs/conversations/main
nice -n 10 npx vitest run libs/conversations/context/test/private-context.test.ts libs/conversations/turns/test/write-priority.test.ts
nice -n 10 npx vitest run apps/server/test/conversations/summary/chat-summary.test.ts
```

The [publication tests](../../../apps/server/test/conversations/children/delivery/child-publication.test.ts)
cover [Side conversation publication](../children/publication/README.md) and also need
PostgreSQL and OpenFGA. They check a repeated request after a lost reply and a change of
access during review. They use the
[review checks](../children/publication/src/publication.validators.ts) to read signed details
before testing a change of conversation or turn.

[Private chat access](../sessions/access/README.md) keeps internal routine sessions out of
public chat requests. Server still checks the member's access to each conversation.

```ts
import { isPublicChatId } from '@opencrane/conversations-sessions-access/public-id';

const publicId = isPublicChatId('team-chat');
```

## Folders

- [Sessions](src/sessions/README.md) holds the assistant creation lookup.
- [Turns](src/turns/README.md) holds the colleague, saved command and welcome list lookups.

## Where to read more

- [Source guide](src/README.md) maps the three lookup files in this package.
- [Server chat](../../../apps/server/src/chat/README.md) explains the requests and live updates.
- [Lookup contracts](README.robot.md) give the entry points, limits and failure cases.
- [Why NATS holds the event log](../../../docs/adr/0001-event-store-nats-jetstream.md) explains storage.
- [The domain map](../../../docs/architecture/areas.md#conversations) shows how the conversation packages fit together.
