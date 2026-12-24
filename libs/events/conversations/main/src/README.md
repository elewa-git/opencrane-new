# Conversation fields

New conversations and replayed events must agree on the people and the history they refer to.

## What it is responsible for

Check identifiers, membership and personal preferences without querying another service.

## Main files

- [Modes](modes.ts) names the kinds of conversation and assistant.
- [IDs](ids.ts) checks the strings that appear in chat subjects.
- [Groups](groups.ts) checks direct chat participants and distinguishes the
  current group command limit from the historical limit.
- [Children](children.ts) relates initial joins to the parent message and request.
- [Preferences](preferences.ts) checks read positions and archive settings.

## How it connects

The [package guide](../README.md) explains how Protocol and the event registry
use these Zod checks.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-conversations` at the repository root.
