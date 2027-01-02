# Authentication tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Main](../README.md) › Authentication tests

**Checking settings and shared code for sign-in**

Prepare sample input → **Run the settings and codec tests** → Check the result

The tests in this folder cover sign-in settings and the shared codec. Related Auth libraries
test protected cookies, expiry and service identity, and they try incomplete scan
requests. A failure could mean that the wrong caller is accepted or a genuine one is turned
away.

## What it is responsible for

Check sign-in settings and the shared codec. Flow, Sessions, Computers and Tokens keep their
own tests for cookies and credentials.

## Main files

- [`config.test.ts`](config.test.ts) checks sign-in settings and the public provider name.
- [`codec.test.ts`](codec.test.ts) checks the shared codec.

These related tests and helpers have other owners.

- [Header tests](../../cookies/test/README.md) check which cookie values reach the session reader.
- [Sign-in helpers](../../../../tests/fixtures/auth/test/fixtures.ts) issue cookies with the same settings as the tests.
  They belong to the [Auth fixtures](../../../../tests/fixtures/auth/README.md) with the other integration helpers.
- [OpenID Connect tests](../../oidc/test/README.md) exercise the local provider and return paths.
- [`flow.test.ts`](../../flow/test/flow.test.ts) in Flow checks the protected sign-in cookie.
- [Session tests](../../sessions/test/session.test.ts) in Sessions check the signed-in session.
- [Credential tests](../../computers/test/credentials.test.ts) in Computers check computer credentials.
- [Scanner passes](../../tokens/test/scanner-tokens.test.ts) in Tokens check that both the compiler and the running
  service reject incomplete scan requests. They also check expiry and service identity.

## How it connects

The tests in this folder exercise the [implementation](../src/README.md). Permission decisions belong in the
[OpenFGA tests](../../../authz/main/test/README.md).

See the [auth guide](../README.md) for the wider context.

## How to run or test it

Run the Flow cookie test from the repository root.

```sh
nice -n 10 npm test -- libs/auth/flow/test/flow.test.ts
```
