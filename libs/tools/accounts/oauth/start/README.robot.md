# OAuth Sign-In Attempts and Callbacks

[OAuth Sign-In Attempts and Callbacks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-oauth-start/attempt` | [src/oauth-attempt.ts](src/oauth-attempt.ts) |
| `@opencrane/tools-accounts-oauth-start/callback` | [src/oauth-callback.ts](src/oauth-callback.ts) |
| `@opencrane/tools-accounts-oauth-start/failure` | [src/oauth-failure.ts](src/oauth-failure.ts) |
| `@opencrane/tools-accounts-oauth-start` | [src/oauth-start.ts](src/oauth-start.ts) |
| `@opencrane/tools-accounts-oauth-start/request` | [src/oauth-request.schema.ts](src/oauth-request.schema.ts) |
| `@opencrane/tools-accounts-oauth-start/setup` | [src/oauth-setup.logic.ts](src/oauth-setup.logic.ts) |

## Contract

- `prepareOAuthAttempt` creates separate random values for state, verifier and identity checks,
  binds custody to the owner and reviewed permissions, and returns an unknown result when
  preparation fails to avoid disclosing private values.
- `startPersonalOAuth` and `claimPersonalOAuthCallback` accept session context and
  configuration only from trusted server code, reject repeated callback parameter names and
  refuse stale attempts after waiting for the profile lock.
- `takePersonalOAuthClaim` resolves a lost reply solely within the current worker invocation.
- `oauthFailureSchema` wraps failed start, callback, exchange or save outcomes so Server
  handlers can inspect diagnostic errors without copying provider details into JSON or object
  spreads.
- `matchesOAuthSetup` and `personalOAuthConfigured` check settings only. They create no
  private values and do not contact the provider.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/oauth/start
nice -n 10 npx vitest run libs/tools/accounts/oauth/start/test
```
