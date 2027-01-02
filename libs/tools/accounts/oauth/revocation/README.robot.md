# Personal OAuth revocation

[Personal OAuth revocation](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-oauth-revocation/testing/worker` | [src/oauth-revoke-worker.ts](src/oauth-revoke-worker.ts) |
| `@opencrane/tools-accounts-oauth-revocation` | [src/revoke-account.ts](src/revoke-account.ts) |

## Contract

- `revokePersonalOAuth` verifies membership and the refresh lock, appends only the local
  revocation to the event log and returns a credential-free confirmation.
- `prepareRevoke` matches the original account event to an earlier receipt or the named
  generation, and `resolveRevocationTokens` requires original private contents before parsing
  saved tokens and collecting earlier retained access tokens.
- `finishPersonalOAuthRevoke` runs privately after the recorded local revocation, checks saved
  provider settings before contacting the provider and retires only matching copies that
  predate the revocation.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/oauth/revocation
```
