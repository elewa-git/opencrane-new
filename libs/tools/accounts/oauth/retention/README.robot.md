# Retained OAuth access tokens

[Retained OAuth access tokens](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-oauth-retention/expiry` | [src/oauth-access-expiry.ts](src/oauth-access-expiry.ts) |
| `@opencrane/tools-accounts-oauth-retention/retained` | [src/oauth-retained-access.ts](src/oauth-retained-access.ts) |

## Contract

- `retainAccessToken` writes one access-only copy bound to the original saved generation, and
  `readRetainedAccess` requires the exact private copy matching both that generation and its
  expiry.
- `retireExpiredAccess` checks the saved generation and expiry in authoritative account history
  before deleting the access-only copy.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/oauth/retention
```
