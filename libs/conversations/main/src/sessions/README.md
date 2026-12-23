# Session context

When someone asks a follow-up question, select the earlier words the assistant may use.

See [Conversation source](../README.md) for the surrounding code.

## What it is responsible for

Keep private exchanges with the person who asked. For a shared session, use
the history available at the first saved start of the turn, even after a retry.
An unfinished reply or one whose output was lost appears as incomplete.

## Main files

- [private-context.ts](private-context.ts) excludes other people's questions and
  assistant replies from turns that used Memory.
- [shared-context.ts](shared-context.ts) stops at the first start of the current turn.
- [public-id.ts](public-id.ts) keeps internal routine IDs out of public chat requests.

## How it connects

[Server](../../../../../apps/server/src/chat/turn-credentials.ts) checks the
[session settings](../../../../events/main/src/session-configuration.ts) and loads the chat
through Event Store. These readers work on the supplied events in memory.
If the session type conflicts with the saved turn, Server refuses to prepare its history.

## How to run or test it

Run [the private context test](../../../../../apps/server/test/private-context.test.ts)
from the repository root. This test uses in-memory exchanges.

```sh
nice -n 10 npx vitest run apps/server/test/private-context.test.ts
```
