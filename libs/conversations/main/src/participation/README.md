# Participation

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Conversations](../../../README.md) › [Main](../../README.md) › [Conversation source](../README.md) › Participation

**Joining and leaving a chat**

Server identifies the member → **Check their current join** → Show the permitted history

People come and go from group chats, so past membership alone cannot decide what they may
read. The participation checks find a person's current join, then check whether they still
belong and whether the chat has closed.

## What it is responsible for

Check whether the person still belongs to this installation and this conversation.
Find their current join and check whether the conversation has closed. A removal
ends the old period of access, even if the same person joins again.

## Main files

[member-session.ts](member-session.ts) finds the signed-in member and checks
permission for a read or write. Server supplies a verified session and checks
the website’s origin before a write.

[access.ts](access.ts) checks reads, writes and live subscriptions.

[groups.ts](groups.ts) checks saved group membership for Account, chat invitations
and desktop control. Starting a group chat checks that the people selected are
still the people the requester reviewed.

[participants.ts](participants.ts) lists the people in a chat. It checks the list
the creator reviewed before inviting someone. If someone else has changed the
list, the creator must review it again.

[close.ts](close.ts) saves the first close. An
[administrator](../turns/group-close-access.ts) can close a group after its
creator has left the installation. This gives them no right to read the chat.

[Participation settings](../../../../people/main/src/membership/groups/options.ts)
in `@opencrane/people/group-options` supply the silo, event store, database
reader and access binding.

[participation.ts](participation.ts) reads membership, joins, removals and closures.
It starts with [the original participants](../../../../people/main/src/effective-access/initial-joins.ts)
and applies later changes. Someone invited to a shared side chat can read
messages from the start. Their own join still determines whether they have access.
[Child access](../turns/child-access.ts) checks that a side conversation still
has the original joins it inherited from its parent.

## How it connects

Server uses the result to allow or refuse reading, posting and live updates.

[Server](../../../../../apps/server/src/chat/routes.ts) supplies the member and chat IDs.
The reader looks up older changes in PostgreSQL and verifies each against the
[event log](../../../../event-store/README.md). Newer changes have their own
participation stream. Missing access prevents the reader from returning the chat.

At [startup](../../../../../apps/server/src/main.ts), a server with chat enabled
checks that the worker has indexed older closures. If it has fallen behind,
startup stops until the worker catches up.

### Business logic

```mermaid
flowchart TD
  decision{"Does the person have a current join?"} -->|Yes| yesPath["Check membership and history limits"]
  decision -->|No| noPath["Withhold the chat"]
```

- If the participant list changes during review, the creator must review it again before
  inviting someone.
- An administrator can close a group after its creator leaves the installation, but this
  gives the administrator no right to read the chat.
- When chat is enabled, Server will not finish starting until the worker has caught up with
  the record of older closures.

<details>
<summary>Technical details</summary>

When a person rejoins a chat, their new join determines how much history they can see.

See [Conversation source](../README.md) for the surrounding code.

</details>

## How to run or test it

Run [the chat membership test](../../../../../apps/server/test/conversations/access/chat-membership.test.ts)
from the repository root. This test supplies membership events in memory.

```sh
nice -n 10 npx vitest run apps/server/test/conversations/access/chat-membership.test.ts
```
