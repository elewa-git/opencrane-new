# Conversation evidence for decisions

[Conversation evidence for decisions](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-conversation/catchup` | [src/decision-conversation-catchup.ts](src/decision-conversation-catchup.ts) |
| `@opencrane/models-decisions-conversation` | [src/decision-conversation.ts](src/decision-conversation.ts) |
| `@opencrane/models-decisions-conversation/summary` | [src/decision-summary.ts](src/decision-summary.ts) |

## Contract

- `decisionConversationReader` uses projection positions to find events, then checks each one
  against the authoritative log within the access deadline.
- `caughtUpConversation` does not extend the caller's deadline while a shared read is pending.
- `decisionChatSummary` keeps payer and approval facts without chat text, and estimates
  retained bytes so the summary cache can enforce its memory limit.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/conversation
nice -n 10 npx vitest run libs/models/decisions/conversation/test
```
