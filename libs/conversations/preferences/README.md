# Conversation preferences

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Conversation preferences

**Keeping a chat list up to date**

Member archives or reads → **Check and save the choice** → Worker updates the list

## What this is

Members of the same chat may want different things from their own lists. One person can
archive a conversation while another keeps it active. Preferences saves each member's
archive choice and how far they have read, for their current time in the chat.

## Where it fits

Within [Conversations](../README.md), [Server](../../../apps/server/src/chat/README.md)
passes a member's command here. [Participation](../participation/src/access.ts)
checks the current join. [Authz](../../authz/main/README.md) checks that the
records granting access stay current until the write.
[Event Store](../../event-store/main/README.md) saves the command.
The conversation worker copies the saved choice into PostgreSQL.

```mermaid
flowchart LR
  server["Server"] -->|archive or read command| choices["Preferences"]
  choices -->|check the join and session| access["Conversation access"]
  choices -->|check access before saving| authz["Authz"]
  choices -->|verify history and save the choice| store["Event Store"]
  store -->|saved preferences| worker["Ops worker"]
  worker -->|updates the current join| db["PostgreSQL"]
  db -->|visible events and progress| choices
```

### Business logic

```mermaid
flowchart TD
  decision{"Can the member see this message?"} -->|Yes| yesPath["Check and save read position"]
  decision -->|No| noPath["Leave read position unchanged"]
```

- Someone who leaves and returns starts with new choices, and a join without a saved choice
  begins as active.
- If another device has already changed the archive choice, the member can reload the list.
- A member can mark a message as read only if they can see it and its saved event matches
  the displayed position.

## What it is responsible for

- Match a choice to the chat, the member and the current join.
- Check a read marker against a visible event before advancing it.
- Check access again before saving a command or confirming a retry.
- Report whether the worker has applied the saved change.

## Processes it handles

**A member archives a chat.** The command refers to the previous archive
position. If another device changed the choice, the member can reload the list.

**A member reads a message.** The saved event must match the displayed
position. The reader can mark only a message they can see as read.

**A reply goes missing.** Retrying the same command checks the original
request and current access before confirming what was saved.

## How to run or test it

Run the [Server checks](../../../apps/server/test/conversations/direct/README.md)
from the repository root with the [test services](../../../apps/server/README.md).

```sh
nice -n 10 npm run typecheck -w @opencrane/conversations-preferences
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/direct/closing.test.ts
```

When Server has checked access, a join without a saved choice starts active.

```ts
import { listPreference } from '@opencrane/conversations-preferences/list-preference';

const initial = listPreference('join-1', null);
```

## Where to read more

- [Source](src/README.md) describes how the checks fit together.
- [Commands and retries](README.robot.md) describes limits and failure cases.
- [Conversation list](../../projections/conversations/list/README.md) explains the visible revision.
