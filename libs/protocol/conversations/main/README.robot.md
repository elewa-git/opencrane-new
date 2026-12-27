# Conversation row contract

## Import

Import `conversationRow` and `chatConversationSchema` from `@opencrane/protocol-conversations/rows`.
[Server](../../../../apps/server/src/chat/lists/conversation-list.ts) sets `kind` to
`conversationRow` for a conversation. Web checks it with the schema.
The [row schema](src/rows.ts) is one branch of the list returned by
[chatListWithWelcomeSchema](../../chat/directory/src/directory.ts). The welcome entry and
cursor are checked outside this package.

## Choices

Import `conversationModeSchema`, `assistantKindSchema` and `conversationStatusSchema`
from `@opencrane/protocol-conversations/modes`. Web reads their `enum` values. Server checks the closed status before offering the close action.
[The choices](src/modes.ts) use the [saved modes](../../../events/conversations/main/src/modes.ts)
and [assistant kinds](../../../events/agents/main/src/kinds.ts).

## Composer defaults

Import `sessionDefaults` and `sessionDefaultsSchema` from
`@opencrane/protocol-conversations/session-defaults`.
The [helper](src/session-defaults.ts) uses
[session configuration](../../../events/conversations/session/src/session-configuration.ts)
with Memory disabled. It returns only `executionMode`. A personal assistant
starts with `memory_free` and a shared assistant with `restricted`.
[Turn fields](../../../events/conversations/turns/src/fields.ts) define those values.
The browser cannot infer access rights from either one.

## Variants

All rows require `conversationId` and `createdAt` strings. Direct chats and assistant
sessions also require `createdBy`. Earlier group rows may omit it.
The optional `kind` is `conversation`. Reject fields outside the selected variant.

- `agent_session` requires `assistantId` and can supply the assistant kind and payer.
  Earlier assistant rows may omit `mode`. Their parsed output includes it.
- `direct` requires exactly two different participant IDs including `createdBy`.
- `group` accepts the participant list and optional group and snapshot fields.
  The write limits are enforced by [the event checks](../../../events/conversations/main/README.robot.md).
