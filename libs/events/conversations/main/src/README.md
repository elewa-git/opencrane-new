# Conversation fields

New conversations and replayed events must agree on the people and the history they refer to.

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

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-conversations` at the repository root.
