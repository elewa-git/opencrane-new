# Transcript and receipt names

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Conversation messages](../README.md) › Transcript and receipt names

**Following a conversation**

Server releases rows the member may see → **Recognise the kind of change** → Web shows it or confirms the command

## What this is

Creating a chat and posting its first message leave two different records. Web needs to tell
them apart before it can show a message or confirm that a request was saved. This package
gives Web and the writers of those records the same names for each change.

## Where it fits

Web uses these names after Protocol has checked a row. They help it decide how to display
the change or whether the row answers a command.

This [conversation protocol](../README.md) package supplies the names used in
[Web state](../../../../apps/web/state/conversations/README.md). Server selects the
fields a member can see and [Protocol](../../chat/feed/src/feed.ts) checks the row
before a store decides how to display it. The browser reads the same names
as the writers of [saved events](../../../events/README.md).

```mermaid
flowchart LR
  store["Web stores"] -.-> names["Transcript and receipt names"]
  display["Message and file readers"] -.-> names
  store -.-> rows["Protocol row checks"]
  names -.-> chat["Conversation changes"]
  names -.-> reports["Computer reports"]
  names -.-> decisions["Decisions"]
  names -.-> uploads["File changes"]
```

### Business logic

- A saved message is distinct from a new conversation or a changed preference.
- File receipts, commands, permission decisions and tool reports each have their own name.
- Visible reply fragments are matched to the completed message and the outcome of its turn.
- A store that recognises a receipt must also check the command ID.
- A name grants no access, because Server checks the member's access before releasing the
  row.

## What it is responsible for

- Distinguish a saved message from a new conversation or preference.
- Identify a file receipt, command, permission decision or tool report.
- Match visible reply fragments to completed messages and turn outcomes.

## Processes it handles

A store can use the event name to recognise a receipt, then check the command ID.
The name alone grants no access. The checks run in the browser without a network
request. Server checks the member's access before releasing the row.

## How to run or test it

Use `ConversationEvent` after checking a row.

```ts
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';

const confirmsMessage = row.type === ConversationEvent.Posted;
```

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-conversations-transcript
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/conversations/transcript/test
```

## Where to read more

- [Receipt contract](README.robot.md) covers the saved names and caller checks.
- [Source guide](src/README.md) links the code Web imports.
- [Test guide](test/README.md) explains how the examples stay independent.
