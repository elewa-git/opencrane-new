# Personal OAuth renewal

[Personal OAuth renewal](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-oauth-renewal/save` | [src/oauth-refresh-save.ts](src/oauth-refresh-save.ts) |
| `@opencrane/tools-accounts-oauth-renewal/worker` | [src/oauth-refresh-worker.ts](src/oauth-refresh-worker.ts) |
| `@opencrane/tools-accounts-oauth-renewal` | [src/oauth-refresh.ts](src/oauth-refresh.ts) |
| `@opencrane/tools-accounts-oauth-renewal/request` | [src/refresh-request.schema.ts](src/refresh-request.schema.ts) |
| `@opencrane/tools-accounts-oauth-renewal/testing` | [test/steps.ts](test/steps.ts) |

## Contract

- `startPersonalOAuthRefresh` checks the current account against saved generation, service and
  tool policy, and `claimPersonalOAuthRefresh` binds one worker under the profile lock before
  confirming that worker identity from saved history.
- `takePersonalOAuthRefreshClaim` consumes only the original live claim object, and
  `exchangePersonalOAuthRefresh` keeps the verified reply private so `refreshSaveEvidence`
  exposes evidence for that original reply alone.
- `savePersonalOAuthRefresh` verifies whether the generation is already recorded, rechecks
  permission, expiry and evidence under the profile lock and records the renewal against the
  exact claimed attempt.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/oauth/renewal
nice -n 10 npx vitest run libs/tools/accounts/oauth/renewal/test
```
