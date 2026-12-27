# Requester, payer and plan checks

[Requester, payer and plan checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-model-admission` | [src/decision-context.ts](src/decision-context.ts) |
| `@opencrane/models-decisions-model-admission/decision-identity` | [src/decision-identity.ts](src/decision-identity.ts) |
| `@opencrane/models-decisions-model-admission/model-admission` | [src/model-admission.ts](src/model-admission.ts) |
| `@opencrane/models-decisions-model-admission/personal-tool-activity` | [src/personal-tool-activity.ts](src/personal-tool-activity.ts) |

## Contract

- `modelAdmission` checks the gateway request against the verified turn before selecting a
  payer.
- `recordRequestedTools` records only a complete provider response. Prompts, arguments and
  returned facts stay out of the decision stream.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/model-admission
```
