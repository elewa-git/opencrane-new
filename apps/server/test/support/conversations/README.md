# Conversation fixtures

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server test fixtures](../README.md) › Conversation fixtures

**Testing conversations**

Create a saved chat → **Start or resume the Computer** → Check what each member sees

Conversation tests need realistic chats with members, assistants, messages and uploads
already in place. These helpers build those chats and count how often Server reads their
history. A failure in the tests that use them could mean that a member saw the wrong
messages, or that resuming a chat caused unexpected history reads.

## What it is responsible for

Build test sessions and track history reads while a Computer bridge starts or resumes a
chat.

## Main files

- [Changing permissions](access/README.md) holds a read open during a membership change.

- [Test sessions](sessions/README.md) prepare direct and side conversations.
- [Chat context](chat-context-fixture.ts) supplies the member and their current assistant.
  A [checked inbox](../sockets/README.md) keeps every JSON field for tests
  that check what the member can see.
- [Model choice](chat-default.ts) sets up a default model and provider verification.
- [Read counts](conversation-reads.ts) track how often a test reads a conversation stream.
- [Saved sessions](saved-session.ts) add inputs and uploads to a recorded conversation.
- [Bridge settings](bridge-process.ts) prepare the environment for a separate Computer process.

## How it connects

Conversation tests start from these saved chats and decide which messages each caller should
be able to see.

[Conversation tests](../../conversations/README.md) decide which messages should be visible
to each caller.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/access
```
