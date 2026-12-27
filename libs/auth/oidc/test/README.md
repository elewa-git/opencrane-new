# Browser sign-in tests

These tests check that a browser returns to the right website and the right account.

## What it is responsible for

Exercise a complete sign-in with a local provider. Refuse an incorrect
reply and verify that a session cannot outlive its token.

## Main files

[Provider checks](oidc-client.test.ts) cover sign-in, claims, expiry and sign-out.
[Path checks](return-to.test.ts) cover return destinations and browser URL parsing.

## How it connects

The [client](../src/oidc-client.ts) talks to a disposable
[provider](../../../../tests/fixtures/auth/README.md) on a local port.
The checks reuse [session fixtures](../../main/test/fixtures.ts) and
close each provider afterwards.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/auth/oidc/test`
from the repository root. No external provider is required.
