# Sign-in test provider

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Sign-in test provider

**Testing how people sign in**

Choose a test user → **Sign in through the local provider** → Check the page they reach

Signing in normally depends on an outside identity service, which makes failures hard to
repeat. This local provider plays that part for a chosen test user, covering both sign-in
and logout. If a check fails here, a real person might land on the wrong page or be unable
to sign in afresh when returning to an invitation.

## What it is responsible for

Run a local OpenID Connect provider on a free loopback port. The test chooses a user
and receives the address of the provider. Each instance keeps its own signing key,
login codes and record of requests. Close it when the test ends.

## Main files

The [Sign-in helpers](test/README.md) are kept apart from the local provider and give tests
ready-made sign-in settings and a session for a signed-in user.

The [provider](src/mock-oidc-provider.ts) answers discovery requests, redirects
the caller to the test callback and issues short-lived ID tokens.
The [source guide](src/README.md) describes the exchange.

## How it connects

Client, Server and onboarding tests send their sign-in requests here and check the
destination or logout address that comes back.

The [Auth client tests](../../../libs/auth/oidc/test/oidc-client.test.ts)
exercise the real client against this provider. [Server sign-in tests](../../../apps/server/test/identity/auth-flow.test.ts)
check logout addresses and fresh sign-ins for people returning to an invitation.
The [onboarding checks](../../../apps/server/test/survey/survey-http.test.ts) check the
destination after sign-in. The fixture belongs only to tests.

<details>
<summary>Technical details</summary>

Test sign-in and logout over HTTP without a customer account or a public service.

</details>

## How to run or test it

Run the client checks from the repository root.

```sh
nice -n 10 npm test -- libs/auth/oidc/test/oidc-client.test.ts
```
