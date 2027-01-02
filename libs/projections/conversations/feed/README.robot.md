# Conversations feed projection

[Conversations feed projection](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-conversations-feed` | [src/conversation-projection.infra.ts](src/conversation-projection.infra.ts) |
| `@opencrane/projections-conversations-feed/reading` | [src/conversations.ts](src/conversations.ts) |
| `@opencrane/projections-conversations-feed/rebuild` | [src/conversation-rebuild.procedure.ts](src/conversation-rebuild.procedure.ts) |

## Contract

- Operators must stop readers and workers before calling `rebuildConversationsProjection` to
  replace the feed and participation tables from the authoritative event log, including past
  legacy creation events without a mode.
- `conversations` projects feed rows alongside preference state and the decision index, and
  `readConversation`, `readConversationWindow`, `isHiddenConversationRow`, `listConversations`
  and `listOpenConversations` serve filtered queries and newest-first windows that retain the
  opening post of a long active turn.
- Failed reply batches roll back together with their receipts so streaming text can resume
  cleanly.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/conversations/feed
nice -n 10 npx vitest run libs/projections/conversations/feed/test
```
