# Conversation access tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Conversation tests](../README.md) › Conversation access tests

**Reading a conversation**

Open a chat → **Check membership and access** → Read messages and updates

Being a member of an organisation does not open every chat within it. These tests check both
membership and access to the particular conversation, including chats with long histories or
many unrelated messages. A failure could expose private messages and assistant details, or
keep an authorised person out of their own conversation.

## What it is responsible for

Verify both membership and access to the particular chat. Long histories
and unrelated messages must not prevent an authorised person from
reading a conversation.

## Main files

- [Context failures](chat-context-failure.test.ts) check the close code and
  reason when access ends or a lookup fails. They also inspect the real
  service log for private details.

- [Changing permissions](permissions/README.md) covers removals and slow reads.

- [Membership](chat-membership.test.ts) checks the current state of a
  member before allowing access.
- [Direct chat](direct-chat.test.ts) checks the two participants and
  repeated requests.
- [Personal context](chat-context-live.test.ts) follows assignment and
  revocation through a real identity check.
- [Reading history](chat-read-regressions.test.ts) checks long chats,
  concurrent messages and records written by earlier workers.

## How it connects

Server's chat handlers combine membership, history and permissions, and these tests follow
the replies and live updates a reader receives.

[Server chat handlers](../../../src/chat/README.md) combine membership
and conversation history with permissions in OpenFGA. These tests follow
the resulting HTTP requests and updates on an open connection.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/access/`.
