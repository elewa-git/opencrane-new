# Changes to conversation access

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Conversation tests](../../README.md) › [Conversation access tests](../README.md) › Changes to conversation access

**Reading a conversation**

Start reading a chat → **Recheck changed access** → Continue or end access

Access can change while someone is reading, for example when a member is removed during a
slow history request. These tests cover removals, departures, rejoining, side conversations
and closed chats. A failure could let a former member keep reading, or let a new message
lock a person out of their own chat.

## What it is responsible for

A new message must not lock a person out of their own chat. Losing membership
must end access even when a history query is still running. These tests cover
both cases and check what a person can still read after a conversation closes.

## Main files

- [History requests](chat-access-regression.test.ts) check permission
  during an assistant turn, a tool request, a slow read or a membership change.
- [Subscriptions](socket-changes.test.ts) check when Server closes a socket and
  how often it reads the event store while a connection is idle.
- [Participants](participants.test.ts) exercise competing invitations, departure
  and rejoining. They check which files, desktops and reviews remain available.
- [Side conversations](children.test.ts) compare access inherited from a parent
  chat with a direct invitation. They also check which replies remain visible
  after closure and after rebuilding the conversation tables.
- [Long chats](long-chats.test.ts) measure reads during active streaming and in
  conversations with 100,000 saved messages.

## How it connects

The conversation library checks saved permissions before it releases messages, and
maintainers use these tests to confirm the result.

The [access fixtures](../../../support/conversations/access/README.md) run
[Server](../../../../src/chat/README.md) against OpenFGA, NATS and PostgreSQL.
The [conversation library](../../../../../../libs/conversations/main/README.md)
checks the saved permissions before releasing messages to a reader.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.
Run one worker at a time for the checks that measure response time.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/access/permissions
```
