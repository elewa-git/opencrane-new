# Conversation fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Conversation events](../../README.md) › [Conversation records](../README.md) › Conversation fields

**Keeping conversation history accurate**

Create or update a chat → **Check people and identifiers** → Rebuild the history

A message must point to the same chat and the right people when it is first saved and when
it is replayed months later. These definitions check the identifiers, event subjects and
personal preferences that make this possible. They work from the record alone, without
asking another service.

## What it is responsible for

Check identifiers, event subjects and personal preferences without querying another service.

## Main files

- [Modes](modes.ts) names the three kinds of conversation.
- [IDs](ids.ts) checks the strings that appear in chat subjects.
- [Subjects](conversation.ts) match an event subject to the chat and member.
- [Event names](chat-event-type.ts) distinguish messages, participation,
  preferences, stop requests and closure.

## How it connects

The [package guide](../README.md) explains how Protocol and the event registry
use these Zod checks. The [event envelope](../../../envelope/README.md) identifies the writer.
[Membership](../../membership/src/preferences.ts) checks the archive and read fields for one join.

### Business logic

- A conversation must use one of the three named modes.
- An event subject must match the chat and member it refers to.
- Messages, participation, preferences, stop requests and closure each have distinct event
  names.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-conversations` at the repository root.
