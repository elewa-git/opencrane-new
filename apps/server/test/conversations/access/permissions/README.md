# Changes to conversation access

Check what a member may still see when their access changes while a request
or WebSocket subscription is in progress.

## What it is responsible for

A new message must not lock a person out of their own chat. Losing membership
must end access even when a history query is still running. These tests cover
both cases and check what a person can still read after a conversation closes.

## Main files

- [History requests](../../../chat-access-regression.test.ts) check permission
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

The [access fixtures](../../../support/conversations/access/README.md) run
[Server](../../../../src/chat/README.md) against OpenFGA, NATS and PostgreSQL.
The [conversation library](../../../../../../libs/conversations/main/README.md)
checks the saved permissions before releasing messages to a reader.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.
Run one worker at a time for the checks that measure response time.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/chat-access-regression.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/access/permissions
```
