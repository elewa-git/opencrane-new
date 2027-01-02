# Provider Registry and Authorisation

[Provider Registry and Authorisation](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-providers-registry` | [src/providers.ts](src/providers.ts) |

## Contract

- Input parsing with `providerCommandSchema` is separate from member eligibility checks in
  `providerAuthority` and `providerPermission`.
- Refusals distinguish general denial (`ProviderRefused`), blocked model choices
  (`ProviderChoiceRefused`), missing prices (`ProviderUnpriced`) and revision or command
  mismatches (`ProviderConflict`).
- History reads via `providerHistory` and writes via `appendProvider` treat the event log as
  authoritative, while `reconcileProvider` and `sameProviderPayload` support idempotent receipt
  recovery.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/providers/registry
```
