# Test login provider

Run login and refresh paths against a local identity provider.

## What it is responsible for

Check local login and token refresh, including a delayed login form and a provider refusing
renewal.

## Main files

- [local-oauth-demo.test.ts](local-oauth-demo.test.ts)
- [oauth-provider-refresh.test.ts](oauth-provider-refresh.test.ts)
- [provider-login.test.ts](provider-login.test.ts)

## How it connects

[Server authentication](../../../src/auth/README.md) checks the session. The tests supply
the installation and caller.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/provider
```
