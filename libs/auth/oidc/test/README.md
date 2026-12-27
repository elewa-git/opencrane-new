# Browser sign-in tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Browser sign-in with OpenID Connect](../README.md) › Browser sign-in tests

**Signing in to OpenCrane**

Start a local sign-in provider → **Complete or refuse a sign-in** → Close the provider

Someone signing in should come back to the right website under the right account. These
tests run a complete sign-in against a temporary local provider, then try incorrect replies
and unusual return addresses. A failure could mean that a false reply is accepted, a browser
is sent elsewhere or a session outlasts its token.

## What it is responsible for

Exercise a complete sign-in with a local provider. Refuse an incorrect
reply and verify that a session cannot outlive its token.

## Main files

[Provider checks](oidc-client.test.ts) cover sign-in, claims, expiry and sign-out.
[Path checks](return-to.test.ts) cover return destinations and browser URL parsing.

## How it connects

The [client](../src/oidc-client.ts) talks to a disposable
[provider](../../../../tests/fixtures/auth/README.md) on a local port.
The checks reuse [session fixtures](../../../../tests/fixtures/auth/test/fixtures.ts) and
close each provider afterwards.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/auth/oidc/test`
from the repository root. No external provider is required.
