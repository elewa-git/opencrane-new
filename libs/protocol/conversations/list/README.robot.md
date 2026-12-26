# Conversation list contract

## Section names

Import `ConversationSection` from `@opencrane/protocol-conversations-list/sections`
as a value or a type. `Recent` is `recent`. `Archived` is `archived`.
The [names](src/conversation-section.types.ts) do not import a validator.
A section value does not establish that a person can read a conversation.

## Browser checks

The [workspace addresses](../../../../apps/web/state/navigation/workspace/workspace-addresses.ts)
module builds links using these names. The
[sign-in fixture](../../../../infra/package/journey-provider-navigation.test.ts)
maps this public module into the browser along with the actual entry check.
The fixture serves the same names and strips the TypeScript declarations.
