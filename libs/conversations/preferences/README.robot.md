# Conversation preference contract

Import `stateCommand` and `stateChange` from
[`@opencrane/conversations-preferences`](src/state.ts), and `listPreference` from
[`@opencrane/conversations-preferences/list-preference`](src/list-preference.logic.ts).

## Reading a choice

Use `listPreference` only for an authorised join. A missing choice means
active, with archive and read positions zero. The [worker](../../projections/conversations/preferences/src/conversation-list-state.ts)
keeps the archive fields and the furthest confirmed read position for each join.

## Saving a command

Server checks the member and session before it validates the
[list command](../../protocol/conversations/list/README.robot.md#archive-and-read-commands).
Pass only its parsed result to `stateCommand`.
Use the [member subject](../../events/conversations/main/README.robot.md#preferences)
for reads, commands and retries. Require the current join. A read must
refer to a visible event at or after the member's first visible position.
Check its recorded subject, installation, conversation and ID.
The [child access checks](../participation/src/child-access.ts) identify the parent
and creator records for inherited access. A private session also requires
the correct assistant and, where applicable, its owning group.

The command has ten seconds. Before each append or confirmation, check the
small access records again with the original deadline. Retry a conflict at
most twice. A repeated command ID must match the original member, subject,
request digest and data, including the original archive position.

## Rebuilding the summary

The [stream reader](../../event-store/reads/summary/src/stream-summary.ts) keeps up to
64 member summaries for `chat-preferences`, with a combined estimate of 8 MiB
per store. Count 256 bytes per saved command and 512 per archive choice.
Dropping a summary only affects the next lookup. The saved events still
supply the positions and choices when the reader rebuilds it.

## Confirming a saved choice

For `stateChange`, Server supplies the current join ID. Match the member,
conversation and command before comparing the conversations checkpoint
with the saved sequence. Follow `chatChangeSchema` from
`@opencrane/protocol-chat-changes`. An absent or earlier checkpoint means `applying`.
An equal or later checkpoint means `current`. A preference never changes
permissions, so the permission status is always `current` on this reply.
A missing or mismatched command returns no status.

## Verification

The [direct chat tests](../../../apps/server/test/conversations/direct/closing.test.ts)
cover access, archive and read retries. The [list cases](../../../apps/server/test/conversations/direct/lists.test.ts)
check archived and hidden chats. Run both with the Server test services.
