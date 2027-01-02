# Decision conversation index

[Decision conversation index](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-conversations-decisions` | [src/decision-conversation-index.ts](src/decision-conversation-index.ts) |

## Contract

- `createDecisionConversationIndex` and `indexDecisionConversationEvent` write to the
  projection database, and `DecisionConversationLookup` with `decisionConversationPositions`
  support bounded reads for recent facts on long chats.
- Incoming data is validated with `zod` before repeated position checks, reply deltas index
  identically singly or in replay batches, and missing index tables can be rebuilt from the
  authoritative event log.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/conversations/decisions
nice -n 10 npx vitest run libs/projections/conversations/decisions/test
```
