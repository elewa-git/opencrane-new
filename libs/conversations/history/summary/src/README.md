# Conversation summary sources

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Conversations](../../../README.md) › [Conversation history](../../README.md) › [Conversation history summary](../README.md) › Conversation summary sources

Start with the summary reader to see how recorded events become facts about a chat.

## Main files

- [chat-summary.ts](chat-summary.ts) — Answers questions about a conversation from its summary
- [chat-events.logic.ts](chat-events.logic.ts) — Works out what each event adds to the summary
- [chat-memory-evidence.logic.ts](chat-memory-evidence.logic.ts) — Tracks the Memory facts given to each turn
- [chat-summary-size.logic.ts](chat-summary-size.logic.ts) — Estimates the memory a summary uses
- [chat-summary.types.ts](chat-summary.types.ts) — Describes messages, reports and the summary
  itself

[Verification](../README.robot.md#verification)
