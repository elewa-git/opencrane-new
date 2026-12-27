# Conversations

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Main

**Chat lookups for assistants, colleagues and history**

Server checks an assistant, colleague list, welcome row or retry → **Look up permitted chat details** → Server receives verified results

## What this is

Server needs checked answers before it prepares an assistant chat, lists colleagues, shows a
welcome chat or handles a retried command. This package has four public lookups in three
modules, and each returns its result to Server. Sibling packages under
[Conversations](../README.md) create sessions, save messages and build full history pages.

## Where it fits

```mermaid
flowchart LR
  server["apps/server<br/>chat routes"] -.->|runs lookups| chat["libs/conversations/main<br/>chat lookups"]
  chat -.->|reads saved events| store["libs/event-store<br/>saved chat history"]
  chat -->|reads members, welcome and chat feed| db["PostgreSQL<br/>conversation read tables"]
  chat -.->|checks assistant use and applied changes| auth["libs/authz<br/>permissions"]
  chat -.->|checks each colleague| part["libs/conversations/participation<br/>chat access"]
```

### Business logic

- Permission to use an assistant is checked first. If the chosen configuration requires the
  assistant's payer, a request naming another payer is refused.
- A colleague who is refused access is skipped. An unavailable check is reported to the caller.
- An unseen welcome completion or archive change causes an applying error for the caller.
  Other unseen changes leave the welcome row readable.
- Saved command lookups stay within history visible since the member joined.

<details>
<summary>Technical details</summary>

[Server's chat routes](../../../apps/server/src/chat/routes.ts) call these lookups with the
signed-in member and the connections Server supplies.

- `assistantCreationDetails` in [session-creation.ts](src/sessions/session-creation.ts) calls
  `actsFor` in [Authz](../../authz/README.md), then reads the `assistant.created` event.
- `colleagues` in [reads.ts](src/turns/history/reads.ts) reads the joined members table without
  the caller and checks each person through [Participation](../participation/README.md).
- `chatChange` in the same module reads command state from the conversation feed. If that table
  is behind, it looks for the caller's own message or close.
- `welcomeListChoice` in [list-welcome.ts](src/turns/history/list-welcome.ts) reads a personal
  table and checks saved events in [Event Store](../../event-store/README.md).

Authz also checks whether membership changes have taken effect.
[People](../../people/README.md) contributes an imported type for options and an error class.

[Writes](../writes/README.md) saves chat commands and
[Visible history](../history/public/README.md) builds full history pages.

</details>

## What it is responsible for

Return checked details to Server and keep each answer within the member's access. Server
handles the result, including any refusal or error.

## Processes it handles

1. **Server prepares a new chat with a group assistant.** It asks the
   [assistant creation lookup](src/sessions/session-creation.ts) for the assistant's details.
   Server receives them once permission and any required payer have been confirmed.
2. **A member opens the colleague picker.** Server asks [colleagues](src/turns/history/reads.ts)
   which other joined members can be listed.
3. **A member opens their chat list with a welcome chat.** Server calls the
   [welcome list lookup](src/turns/history/list-welcome.ts) to include a completed welcome
   with its own archive choice. An applying error tells Server that the row is behind.
4. **A member retries a message or close.** Server calls
   [chatChange](src/turns/history/reads.ts) to find out whether the first attempt was saved.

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
