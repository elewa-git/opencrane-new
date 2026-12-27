# Changing access during a chat

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Conversation fixtures](../README.md) › Changing access during a chat

**Protecting a private conversation**

Open a chat → **Change membership during the request** → Check the reply or refusal

Someone can lose access to a chat while Server is still preparing their reply. These helpers
set up two members and a private assistant, then pause the request while membership changes.
A failure in the tests could mean that a removed member received messages, files or approval
cards, or that Server did more reading than expected.

## What it is responsible for

Provide an isolated installation and control when membership changes reach
OpenFGA. Record socket replies and count reads so a test can check both the
data a caller received and the work Server needed to return it.

## Main files

- [Installation](installation.ts) starts Server, creates sessions and saves
  events. It can count requests to OpenFGA.
- [Socket](socket.ts) subscribes to a chat, records why a connection closed
  and can pause the first history query.
- [Side conversation](child-session.ts) supplies a parent invitation, an
  approval review and a screenshot that a member can download.
- [Replies](replies.ts) check the file paths and approval cards returned to a reader.
- [Examples](examples.ts) name the expected membership changes and refusal reasons.

## How it connects

Permission tests choose when each change takes effect, while Server uses its own membership
checks and database queries to decide the reply.

The [permission tests](../../../conversations/access/permissions/README.md)
choose when the event store and conversation tables change. [Socket helpers](../../sockets/README.md)
validate incoming messages against the chat protocol. Server still uses its own
membership checks and PostgreSQL queries.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/access/permissions
```
