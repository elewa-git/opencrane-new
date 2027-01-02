# Personal choices for a conversation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Conversation preferences](../README.md) › Personal choices for a conversation

**Keeping a chat list up to date**

Server supplies the checked command → **Verify access and the message** → Report when the list updates

A member's archive and read settings belong to one period in a chat, so they must be checked
against the current join. This code verifies the choice, keeps a summary of completed
commands and reports when the change reaches the list.

## What it is responsible for

Check current access before recording a preference or confirming an earlier command.

## Main files

- [state.ts](state.ts) — Saves a choice after checking access and reports when it reaches the list
- [read-position.procedure-step.ts](read-position.procedure-step.ts) — Checks the displayed message against its saved event
- [saved-preferences.infra.ts](saved-preferences.infra.ts) — Keeps a summary of completed commands
- [preference-event.logic.ts](preference-event.logic.ts) — Builds the saved choice and recognises a retry
- [list-preference.logic.ts](list-preference.logic.ts) — Gives the chat list a complete set of choices
- [preference.validators.ts](preference.validators.ts) — Checks saved preference fields

[Preference types](state.types.ts) describe the checked command, visible row
and saved choices used by the summary.

## How it connects

[Server](../../../../apps/server/src/chat/routes.ts) supplies the signed-in member
and the command checked by [Protocol](../../../protocol/conversations/list/README.md).
[Conversation access](../../participation/src/access.ts) checks the current join.
The [list reader](../../../projections/conversations/list/README.md) supplies visible choices.

### Business logic

- Current access is checked before a new choice is saved or an earlier one confirmed.
- The displayed message must match its saved event.

## How to run or test it

Follow the [access and retry checks](../README.md#how-to-run-or-test-it).
