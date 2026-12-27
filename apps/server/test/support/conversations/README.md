# Conversation fixtures

Prepare saved chats and observe what the server reads.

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

[Conversation tests](../../conversations/README.md) decide which messages should be visible
to each caller.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/access
```
