# OAuth Identity Verification

[OAuth Identity Verification](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-oauth-identity` | [src/oauth-identity.ts](src/oauth-identity.ts) |

## Contract

- `verifyOAuthIdentity` inspects private saved bytes against operator verification settings
  without making external network requests.
- Public account identifiers are screened with credential pattern checks so secrets and refresh
  tokens cannot be disclosed in saved public fields.
- Invalid claims, missing verification settings and verification library errors produce safe
  errors that hide underlying failures and private provider values.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/oauth/identity
nice -n 10 npx vitest run libs/tools/accounts/oauth/identity/test
```
