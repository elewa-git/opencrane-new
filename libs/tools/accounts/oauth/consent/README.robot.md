# Personal OAuth consent

[Personal OAuth consent](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-oauth-consent/testing/confirmation` | [src/oauth-confirmation.ts](src/oauth-confirmation.ts) |
| `@opencrane/tools-accounts-oauth-consent/testing/exchange` | [src/oauth-worker.ts](src/oauth-worker.ts) |
| `@opencrane/tools-accounts-oauth-consent` | [src/personal-oauth-actions.ts](src/personal-oauth-actions.ts) |

## Contract

- `exchangePersonalOAuth` and `confirmPersonalOAuth` run only from trusted live orchestration
  and are never called by routes or replay handlers.
- `confirmPersonalOAuth` accepts only an original live result carrying `personalOAuthEvidence`
  because copies and event readback cannot confirm an account, verifies the saved provider
  reply before storing the first credential and keeps credentials out of the confirmation
  receipt.
- Conditional event append in `confirmPersonalOAuth` uses the original claim position in the
  event log to block a second activation and matches retries to the original confirmation
  before returning a receipt.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/oauth/consent
```
