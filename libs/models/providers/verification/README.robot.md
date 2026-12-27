# Provider connection checks

[Provider connection checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-providers-verification/permission` | [src/provider-permission.ts](src/provider-permission.ts) |
| `@opencrane/models-providers-verification/routes` | [src/provider-routes.ts](src/provider-routes.ts) |
| `@opencrane/models-providers-verification/routes.types` | [src/provider-routes.types.ts](src/provider-routes.types.ts) |
| `@opencrane/models-providers-verification` | [src/provider-verification.ts](src/provider-verification.ts) |
| `@opencrane/models-providers-verification/types` | [src/provider-verification.types.ts](src/provider-verification.types.ts) |
| `@opencrane/models-providers-verification/provider-check-request` | [src/provider-check-request.procedure.ts](src/provider-check-request.procedure.ts) |
| `@opencrane/models-providers-verification/provider-check-admission` | [src/provider-check-admission.procedure.ts](src/provider-check-admission.procedure.ts) |

## Contract

- `providerRoutes` supplies the route checks without a listener, so the caller must host them.
  Verification stays unavailable when no credential service is configured.
- `checkReservation` requires an unsettled permit matching the request, member, model and
  tariff.
- `runProviderVerification` accounts for one attempt, including uncertain usage. Gateway
  admission consumes that attempt before any upstream bytes are sent.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/providers/verification
```
