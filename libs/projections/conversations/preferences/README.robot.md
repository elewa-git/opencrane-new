# Conversation list preferences

[Conversation list preferences](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-conversations-preferences` | [src/conversation-list-state.ts](src/conversation-list-state.ts) |
| `@opencrane/projections-conversations-preferences/types` | [src/conversation-list-state.types.ts](src/conversation-list-state.types.ts) |

## Contract

- `createConversationListState` and `applyConversationPreference` store per-join preference
  updates in the projection database.
- `ListState` records active-list hiding, archive and read positions, matching event
  identifiers and retry matching for the latest archive command, with the archive position
  starting at zero before the first choice.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/conversations/preferences
```
