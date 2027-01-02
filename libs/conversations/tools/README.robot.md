# Conversation tool delivery

[Conversation tool delivery](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-tools` | [src/tool-delivery.ts](src/tool-delivery.ts) |

## Contract

- Exposes `mayOfferTurnTools`, `toolsForMessage` and `TurnDelivery` to evaluate session
  configuration eligibility and preserve tool choices across retries of the same message.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/tools
```
