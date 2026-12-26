# Connection fixtures

Supply local accounts and credentials for private connection tests.

## What it is responsible for

Prepare OAuth consent, service credentials and local provider replies for account tests.

## Main files

- [oauth-consent.ts](oauth-consent.ts)
- [oauth-custody.ts](oauth-custody.ts)
- [oauth-provider.ts](oauth-provider.ts)
- [personal-key.ts](personal-key.ts)

## How it connects

[Connection tests](../../connections/README.md) choose the account and consent outcome for
each request.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/oauth
```
