# OAuth Provider Transport and Redirects

[OAuth Provider Transport and Redirects](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-oauth-provider/exchange` | [src/oauth-exchange.ts](src/oauth-exchange.ts) |
| `@opencrane/tools-accounts-oauth-provider/redirect` | [src/oauth-redirect.ts](src/oauth-redirect.ts) |

## Contract

- `oauthProviderTransport` pins the checked address if DNS answers change, keeps certificate
  verification enabled and retains the exact private reply bytes up to the byte limit.
- `oauthProviderReplySchema` validates the fields needed for account checks while leaving other
  provider fields in private custody.
- `oauthRedirectUri` validates approved return addresses before consent URLs are built and
  refuses unsafe or ambiguous callbacks.
- Already cancelled calls send nothing and unfinished responses close immediately on
  cancellation or deadline expiry.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/oauth/provider
nice -n 10 npx vitest run libs/tools/accounts/oauth/provider/test
```
