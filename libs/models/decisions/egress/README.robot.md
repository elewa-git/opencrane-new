# Outbound web access checks

[Outbound web access checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-egress/admission` | [src/egress-admission.ts](src/egress-admission.ts) |
| `@opencrane/models-decisions-egress/capability` | [src/egress-capability.ts](src/egress-capability.ts) |
| `@opencrane/models-decisions-egress/egress-turn` | [src/egress-turn.logic.ts](src/egress-turn.logic.ts) |

## Contract

- `egressRequests` supplies the request handler. The same saved turn checks apply when a pass
  is issued and when a connection opens.
- `requireSavedEgressTurn` allows restricted Memory web use only when the saved turn has the
  personal kind. A missing permission receipt is reported separately from an unavailable
  permission service.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/egress
nice -n 10 npx vitest run libs/models/decisions/egress/test
```
