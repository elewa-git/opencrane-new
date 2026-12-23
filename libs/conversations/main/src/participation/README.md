# Participation

When a person rejoins a chat, their new join determines how much history they can see.

See [Conversation source](../README.md) for the surrounding code.

## What it is responsible for

Check whether the person still belongs to this installation and this conversation.
Find their current join and check whether the conversation has closed. A removal
ends the old period of access, even if the same person joins again.

## Main files

[access.ts](access.ts) checks reads, writes and live subscriptions.

[groups.ts](groups.ts) checks saved group membership for Account, chat invitations
and desktop control. Starting a group chat checks that the people selected are
still the people the requester reviewed.

[Options](options.ts) names the silo, event store, database reader and access binding.

[participation.ts](participation.ts) reads membership, joins, removals and closures.
[Child access](../turns/child-access.ts) checks that a side conversation still
has the original joins it inherited from its parent.

## How it connects

[Server](../../../../../apps/server/src/chat/routes.ts) supplies the member and chat IDs.
The reader looks up older changes in PostgreSQL and verifies each against the
[event log](../../../../event-store/README.md). Newer changes have their own
participation stream. Missing access prevents the reader from returning the chat.

At [startup](../../../../../apps/server/src/main.ts), a server with chat enabled
checks that the worker has indexed older closures. If it has fallen behind,
startup stops until the worker catches up.

## How to run or test it

Run [the chat membership test](../../../../../apps/server/test/chat-membership.test.ts)
from the repository root. This test supplies membership events in memory.

```sh
nice -n 10 npx vitest run apps/server/test/chat-membership.test.ts
```
