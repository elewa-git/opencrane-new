# Plan offers and usage

[Plan offers and usage](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-chatgpt-plan/diagnostics` | [src/diagnostics.ts](src/diagnostics.ts) |
| `@opencrane/models-chatgpt-plan` | [src/plan.ts](src/plan.ts) |
| `@opencrane/models-chatgpt-plan/usage` | [src/usage.ts](src/usage.ts) |

## Contract

- `createPlanOffers` compares the offer and builds the message reference from the same grant
  snapshot, without renewing the grant.
- `accountUsage` prefers the named Codex bucket and takes available credits from the count
  because the provider may cap the list.
- `requireFresh` blocks a grant change when the latest membership check fails or cannot
  complete.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/chatgpt/plan
```
