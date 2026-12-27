# Test login provider

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Connection tests](../README.md) › Test login provider

**Connecting a personal account**

Open the login form → **Sign in locally** → Renew the token

Testing sign-in against a local identity provider makes awkward cases easy to repeat. These
tests cover an ordinary login, a form that arrives late and a provider that refuses to renew
access. A failure could mean that a person cannot finish signing in, or that a refused
renewal is handled incorrectly.

## What it is responsible for

Check local login and token refresh, including a delayed login form and a provider refusing
renewal.

## Main files

- [local-oauth-demo.test.ts](local-oauth-demo.test.ts)
- [oauth-provider-refresh.test.ts](oauth-provider-refresh.test.ts)
- [provider-login.test.ts](provider-login.test.ts)

## How it connects

Server authentication checks the resulting session, and the tests supply the installation
and caller.

[Server authentication](../../../src/auth/README.md) checks the session. The tests supply
the installation and caller.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/provider
```
