# Personal tool accounts

[Personal tool accounts](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-personal/refresh` | [src/oauth-refresh-runtime.ts](src/oauth-refresh-runtime.ts) |
| `@opencrane/tools-accounts-personal/testing/hint` | [src/personal-connection-hint.ts](src/personal-connection-hint.ts) |
| `@opencrane/tools-accounts-personal/needs` | [src/personal-connection-needs.ts](src/personal-connection-needs.ts) |
| `@opencrane/tools-accounts-personal/setup` | [src/personal-connection-setup.ts](src/personal-connection-setup.ts) |

## Contract

- `personalOAuthRefresh` saves an attempt so a worker can claim the refresh and send it once.
  Each account history read is limited to ten seconds.
- `personalConnectionMethod` chooses a sign-in form without contacting the provider or writing
  a change. Missing OAuth services must never cause a configured server to prompt for a key.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/personal
```
