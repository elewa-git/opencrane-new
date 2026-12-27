# Conversation history summary

[Conversation history summary](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-history-summary` | [src/chat-summary.ts](src/chat-summary.ts) |
| `@opencrane/conversations-history-summary/types` | [src/chat-summary.types.ts](src/chat-summary.types.ts) |

## Contract

- Starts with no saved positions so the first read processes the complete conversation,
  tracking first positions per event ID and estimating storage cost for saved command or report
  positions.
- Exports `readChatFacts`, `readChatCommandFacts` and `readChatStopRows` alongside shared
  shapes `ChatSummary`, `ChatFacts`, `Message` and `ComputerReports` that readers can inspect
  before knowing whether a session is an assistant session.
- Returns a private copy reflecting conversation closure even after a late recall, scoping
  resumption data to the requested turn and the report positions needed after a computer
  reconnects.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/history/summary
```
