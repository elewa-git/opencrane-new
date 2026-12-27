# Company tool accounts

[Company tool accounts](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-company/testing/preparation` | [src/company-oauth.ts](src/company-oauth.ts) |
| `@opencrane/tools-accounts-company/opt-in` | [src/company-opt-in.ts](src/company-opt-in.ts) |
| `@opencrane/tools-accounts-company/profile` | [src/company-profile-reader.ts](src/company-profile-reader.ts) |

## Contract

- `changeCompanyOptIn` returns a previous result only when the saved choice and actor match.
- `prepareCompanyOAuthAttempt` privately prepares a silo-owned attempt. It does not save an
  account or make one usable.
- `readCurrentCompanyProfile` returns the same error for missing and mismatched private account
  details.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/company
```
