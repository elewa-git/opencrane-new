# Conversation row contract

## Import

Use `chatConversationSchema` from `@opencrane/protocol-conversations/rows`.
The [row schema](src/rows.ts) is one branch of the list returned by
[chatListWithWelcomeSchema](../../main/src/chat.ts). The welcome entry and
cursor are checked outside this package.

## Choices

Import `conversationModeSchema`, `assistantKindSchema` and `conversationStatusSchema`
from `@opencrane/protocol-conversations/modes`. Web reads their `enum` values.
[The choices](src/modes.ts) use the [saved modes](../../../events/conversations/main/src/modes.ts)
and [assistant kinds](../../../events/agents/src/kinds.ts).

## Variants

All rows require `conversationId` and `createdAt` strings. Direct chats and assistant
sessions also require `createdBy`. Earlier group rows may omit it.
The optional `kind` is `conversation`. Reject fields outside the selected variant.

- `agent_session` requires `assistantId` and can supply the assistant kind and payer.
  Earlier assistant rows may omit `mode`. Their parsed output includes it.
- `direct` requires exactly two different participant IDs including `createdBy`.
- `group` accepts the participant list and optional group and snapshot fields.
  The write limits are enforced by [the event checks](../../../events/conversations/main/README.robot.md).
