# History views

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Conversations](../../../README.md) › [Conversation history](../../README.md) › [Visible Conversation History](../README.md) › History views

Start with the history row loader because it brings together paging, join limits and permitted
fields.

## Main files

- [display.ts](display.ts) — Selects chat fields that are safe to display
- [list-summary.ts](list-summary.ts) — Builds the title and status for a conversation list
  entry
- [public-history.ts](public-history.ts) — Checks the original creation record for any
  requested page
- [rows.ts](rows.ts) — Loads and prepares a page of permitted history
- [rows.types.ts](rows.types.ts) — Describes the options supplied by Server for history views

[Verification](../README.robot.md#verification)
