# Tool account test helpers

Check company sign-in, personal renewal and provider revocation in isolation.

## What it is responsible for

Let the credential tests call the individual steps of each operation.
The code that runs in a silo cannot import test helpers.

## Main files

- [needs.ts](needs.ts) exposes the check for one missing account to the sign-in tests.
- [maintenance.ts](maintenance.ts) lets tests check a single private copy or a whole page.
- [consent.ts](consent.ts) exposes the individual start, claim, exchange and confirmation
  steps to the custody tests.
- [oauth-redirect.test.ts](oauth-redirect.test.ts) checks the local browser return address.
- [oauth-exchange.test.ts](oauth-exchange.test.ts) checks one request against a local provider.
- [oauth-identity.test.ts](oauth-identity.test.ts) checks signatures and account identifiers.
- [company.ts](company.ts) exposes only the company sign-in preparation step for tests.
- [renewal.ts](renewal.ts) exposes individual renewal steps and the private revocation worker.

## How it connects

The [credential tests](../../../models/main/test/connection-custody.test.ts)
check that [preparation](../src/company/company-oauth.ts) refuses a changed
admin, company choice or service. The application has no route for this step.
The same tests simulate lost replies and permission changes during
[renewal](../src/oauth/README.md). No test entry point exposes raw tokens.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/main/test/connection-custody.test.ts -t 'company OAuth'`
with the [Models test services](../../../models/main/README.robot.md#run-and-test).
Run `nice -n 10 npx vitest run libs/tools/accounts/test/oauth-exchange.test.ts libs/tools/accounts/test/oauth-identity.test.ts`
to check the provider request and identity verification.
