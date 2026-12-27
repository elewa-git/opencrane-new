# Authentication tests

These tests check that only the intended caller can use a session or token.

## What it is responsible for

Exercise the sign-in exchange against a local provider and cover unsafe redirects, cookie handling
and credentials issued for a specific service.

## Main files

- [Session fixtures](fixtures.ts) issue cookies with the same settings as the tests.
- [`mock-oidc-provider.ts`](../../../../tests/fixtures/auth/src/mock-oidc-provider.ts)
  stands in for the sign-in service.
- [`config.test.ts`](config.test.ts) checks sign-in settings and the public provider name.
- [`flow.test.ts`](flow.test.ts) checks sign-in from start to return.
- [`return-to.test.ts`](return-to.test.ts) covers redirect destinations.
- [Scanner passes](scanner-tokens.test.ts) check that both the compiler and the running
  service reject incomplete scan requests. They also check expiry and service identity.

## How it connects

These checks exercise the [implementation](../src/README.md). Permission decisions belong in the
[OpenFGA tests](../../../authz/main/test/README.md).

See the [auth guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/auth/main/test/return-to.test.ts
```
