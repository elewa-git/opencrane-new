# Conversation list contract

## Section names

Import `ConversationSection` from `@opencrane/protocol-conversations-list/sections`
as a value or a type. `Recent` is `recent`. `Archived` is `archived`.
The [names](src/conversation-section.types.ts) do not import a validator.
A section value does not establish that a person can read a conversation.

## Request validation

Server imports `conversationListQuery` from `@opencrane/protocol-conversations-list/query`.
The [validator](src/conversation-list-query.ts) rejects any extra fields. If omitted,
`section` is `recent`, `q` is empty and `limit` is 20. The search text is at most
100 characters. The page size must convert to an integer from 1 through 50.
The optional `cursor` is at most 2,000 characters. The
[page reader](../../../conversations/main/src/turns/history/list-cursor.ts)
checks that the token belongs to the viewer and the current search.

## Archive and read commands

Use `DirectAction` and `chatStateCommandSchema` from
`@opencrane/protocol-conversations-list/preferences`. Both actions require
`id` and `joinEventId`. The [command checks](src/preferences.ts) reject
extra fields and apply the [chat ID rules](../../../events/conversations/main/src/ids.ts).

An `archive` command has a boolean `archived` and a non-negative integer
`expectedArchivePosition`. A `read` command needs a positive integer
`throughPosition` and a `throughEventId`. [Conversation preferences](../../../conversations/preferences/README.robot.md)
checks the join and verifies which events the member can read.

## Selecting visible entries

Import `matchesSection` from `@opencrane/protocol-conversations-list/query`.
[Server](../../../../apps/server/src/chat/routes.ts) applies the same filter to an
authorised conversation and to the welcome entry. An archived entry matches
only `archived`. An entry that has not been archived matches only `recent`.
This check never establishes that someone has access.

## Browser checks

The [workspace addresses](../../../../apps/web/state/navigation/workspace/workspace-addresses.ts)
module builds links using these names. The
[sign-in fixture](../../../../infra/package/journey-provider-navigation.test.ts)
maps this public module into the browser along with the actual entry check.
The fixture serves the same names and strips the TypeScript declarations.
