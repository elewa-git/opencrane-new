# Authentication tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Main](../README.md) › Authentication tests

**Proving who is making a request**

Create a sample session or pass → **Try valid and invalid uses** → Check what is accepted or refused

A session or pass should work only for the caller it was made for. These tests check sign-in
settings, protected cookies, expiry and service identity, and they try incomplete scan
requests. A failure could mean that the wrong caller is accepted or a genuine one is turned
away.

## What it is responsible for

Check sign-in settings, cookies and credentials issued for a specific service.

## Main files

- [Header tests](../../cookies/test/README.md) check which cookie values reach the session reader.
- [Session fixtures](fixtures.ts) issue cookies with the same settings as the tests.
- [OpenID Connect tests](../../oidc/test/README.md) exercise the local provider and return paths.
- [`config.test.ts`](config.test.ts) checks sign-in settings and the public provider name.
- [`flow.test.ts`](flow.test.ts) checks the protected sign-in cookie.
- [Scanner passes](scanner-tokens.test.ts) check that both the compiler and the running
  service reject incomplete scan requests. They also check expiry and service identity.

## How it connects

These checks exercise the [implementation](../src/README.md). Permission decisions belong in the
[OpenFGA tests](../../../authz/main/test/README.md).

See the [auth guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/auth/main/test/flow.test.ts
```
