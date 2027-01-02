# Conversation text

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Conversation events](../README.md) › Conversation text

**Saving and replaying conversation text**

Check access and event kind → **Validate text for storage** → Copy utterance into chat history

## What this is

Messages, summaries and routine instructions carry different surrounding fields, yet their
text must obey the same storage rules before display or replay. This package checks
conversation text in memory so oversized entries and unusable text stop before entering chat
history. Every check opens no external connections.

## Where it fits

Within [Conversation events](../README.md), this package checks text in
memory. The [event registry](../../main/src/registry.ts) applies those
checks when a record is saved. [Conversations](../../../conversations/main/README.md)
uses them when it rebuilds a message or prepares the next turn.

```mermaid
flowchart LR
  events["Event registry"] -.-> prose["Conversation text"]
  readers["Conversation readers"] -.-> prose
  prose -.-> fields["Storage rules"]
```

### Business logic

- Reading the utterance returns only the text and leaves out the other fields on the record.

## What it is responsible for

- Limit the length of a saved message.
- Reject characters PostgreSQL cannot store.
- Read the utterance without including other fields from its record.

## Processes it handles

The caller checks who may read the conversation and which event arrived.
The [text checks](src/prose.ts) reject unusable text before a reader
copies it into the chat history. They open no connections.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-conversations-prose
nice -n 10 npx vitest run --maxWorkers=1 libs/events/conversations/prose/test
nice -n 10 npx vitest run --maxWorkers=1 tests/events/registry/test/conversation-plaintext.test.ts
```

This example checks one piece of text before it becomes part of a record.

```ts
import { conversationProseSchema } from '@opencrane/events-conversations-prose';

const text = conversationProseSchema.parse('The meeting moved to Thursday.');
```

## Where to read more

- [Field rules](README.robot.md) gives the size limit and the shape of a saved message.
- [Reader examples](test/README.md) cover missing fields and the exact size limit.
- [Source guide](src/README.md) shows where the shared character check lives.
- [Saved messages](../../../../tests/events/registry/test/conversation-plaintext.test.ts) covers earlier records.
