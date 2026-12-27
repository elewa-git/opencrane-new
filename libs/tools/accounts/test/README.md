# Tool account test helpers

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool accounts](../README.md) › Tool account test helpers

**Checking account connections**

Prepare a test account → **Run one sign-in or renewal step** → Check the saved result and private data

Signing in and renewing an account involve several steps, and any of them can be
interrupted. These helpers let the credential tests run each step separately with local
providers. A failure could mean that a wrong identity was accepted, a private error leaked
or a changed permission was missed.

## What it is responsible for

Let the credential tests call the individual steps of each operation.
The [dependency checks](../../../../.dependency-cruiser.cjs) restrict company sign-in
preparation to the custody tests. Only the cleanup handler, scheduled scanner and
their existing tests can import the account cleanup steps.

## Main files

- [Account hints](../src/personal-connection-hint.ts) check when sign-in can be offered.
  Only the chat reader and its [setup tests](../../../../apps/server/test/connections/profiles/personal-connection-setup.test.ts)
  import this individual check.
- [Account cleanup](../src/connection-reconciliation.ts) lets tests check a single private copy or a whole page.
- [consent.ts](consent.ts) exposes the individual start, claim, exchange and confirmation
  steps to the custody tests.
- [oauth-redirect.test.ts](oauth-redirect.test.ts) checks the local browser return address.
- [oauth-exchange.test.ts](oauth-exchange.test.ts) checks one request against a local provider.
- [oauth-failure.test.ts](oauth-failure.test.ts) keeps the original failure private when copying or
  encoding a reply.
- [oauth-identity.test.ts](oauth-identity.test.ts) checks signatures and account identifiers.
- [Company sign-in](../src/company/company-oauth.ts) checks preparation in the custody tests.
- [Renewal tests](renewal/README.md) exercise the individual steps and interruption cases.
- The [revocation worker](../src/oauth/oauth-revoke-worker.ts) checks a private copy
  before asking the provider to disconnect it. Only the custody tests may call it.

## How it connects

The credential tests call these helpers to simulate lost replies and permission changes.
Company sign-in preparation and the provider revocation worker are limited to the custody
tests, and the application has no route for that preparation. No test entry point exposes
raw tokens.

The [credential tests](../../../models/main/test/connection-custody.test.ts)
check that [preparation](../src/company/company-oauth.ts) refuses a changed
admin, company choice or service. The application has no route for this step.
The [renewal cases](renewal/refresh.test.ts) simulate lost replies and permission changes during
[renewal](../src/oauth/README.md). No test entry point exposes raw tokens.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/main/test/connection-custody.test.ts -t 'company OAuth'`
with the [Models test services](../../../models/main/README.robot.md#run-and-test).
Run `nice -n 10 npx vitest run libs/tools/accounts/test/oauth-exchange.test.ts libs/tools/accounts/test/oauth-identity.test.ts`
to check the provider request and identity verification.
