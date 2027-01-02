# Personal OAuth context

[Personal OAuth context](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-oauth-context/types` | [src/personal-oauth-context.types.ts](src/personal-oauth-context.types.ts) |
| `@opencrane/tools-accounts-oauth-context/handoff` | [src/personal-oauth-handoff.validator.ts](src/personal-oauth-handoff.validator.ts) |

## Contract

- `PersonalOAuthContext` and `RenewalSession` describe the membership lookup before session
  validation requires a saved revision.
- Validating input with `handoffSchema` checks saved handoff fields only and grants no
  permission on its own.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/oauth/context
```
