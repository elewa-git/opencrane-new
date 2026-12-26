# Sign-in test provider

Test sign-in and logout over HTTP without a customer account or a public service.

## What it is responsible for

Run a local OpenID Connect provider on a free loopback port. The test chooses a user
and receives the address of the provider. Each instance keeps its own signing key,
login codes and record of requests. Close it when the test ends.

## Main files

The [provider](src/mock-oidc-provider.ts) answers discovery requests, redirects
the caller to the test callback and issues short-lived ID tokens.
The [source guide](src/README.md) describes the exchange.

## How it connects

The [Auth client tests](../../../libs/auth/main/test/oidc-client.test.ts)
exercise the real client against this provider. [Server sign-in tests](../../../apps/server/test/identity/auth-flow.test.ts)
check logout addresses and fresh sign-ins for people returning to an invitation.
The [onboarding checks](../../../apps/server/test/survey/survey-http.test.ts) check the
destination after sign-in. The fixture belongs only to tests.

## How to run or test it

Run the client checks from the repository root.

```sh
nice -n 10 npm test -- libs/auth/main/test/oidc-client.test.ts
```
