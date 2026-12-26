# Conversation fixtures

Prepare saved chats and observe what the server reads.

## What it is responsible for

Build test sessions and track history reads while a Computer bridge starts or resumes a
chat.

## Main files

- [chat-context-fixture.ts](chat-context-fixture.ts)
- [chat-default.ts](chat-default.ts)
- [conversation-reads.ts](conversation-reads.ts)
- [saved-session.ts](saved-session.ts)
- [bridge-process.ts](bridge-process.ts)

## How it connects

[Conversation tests](../../conversations/README.md) decide which messages should be visible
to each caller.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/access
```
