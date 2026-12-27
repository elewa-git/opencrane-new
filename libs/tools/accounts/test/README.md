# Tool account test helpers

Check company sign-in, personal renewal and provider revocation in isolation.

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
