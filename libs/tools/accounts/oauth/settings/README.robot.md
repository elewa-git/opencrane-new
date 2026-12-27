# OAuth Settings and Callback Path

[OAuth Settings and Callback Path](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-oauth-settings/callback` | [src/callback-path.ts](src/callback-path.ts) |
| `@opencrane/tools-accounts-oauth-settings/change` | [src/oauth-configuration-change.ts](src/oauth-configuration-change.ts) |
| `@opencrane/tools-accounts-oauth-settings/file` | [src/oauth-configuration-file.ts](src/oauth-configuration-file.ts) |

## Contract

- `oauthConfigurationFromFile` reads and validates one server's settings at a time from disk.
- `startOAuthConfigurationChange` and `finishOAuthConfigurationChange` append edit markers and
  completion digests to server history and find the latest change among other server events.
- `personalOAuthCallbackPath` supplies the shared route path for personal OAuth callbacks.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/oauth/settings
```
