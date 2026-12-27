# Provider and model availability

[Provider and model availability](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-providers-policy` | [src/decision-provider.ts](src/decision-provider.ts) |

## Contract

- Provider changes are applied in recorded order. The credential reference must belong to the
  saved provider command, and callers can recheck for later changes.
- The credential is read only for the selected provider and within the original decision
  deadline. Setup availability checks expose neither the credential nor its reference.
- `chatModelPolicy` respects chat pauses for either payer without reading a company key or
  checking funds.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/providers/policy
```
