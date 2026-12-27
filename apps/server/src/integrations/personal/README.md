# Personal connections

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Integrations](../README.md) › Personal connections

**Connecting a personal account to a tool**

Member picks a tool → **Verify key or consent** → Manage the linked account

A member who wants an assistant to work with their own account must first link it. They can
enter a key or give consent on the provider's site, and OpenCrane checks who is signed in
before accepting either.

## What it is responsible for

Keep the account settings, sign-in attempt and safe error response together.
A browser can read the outcome of an attempt. Only a request from the same
site and the original session can finish it.

## Main files

- [The key route](personal-key-routes.ts) accepts a key and returns the status of the account.
- [Sign-in routes](personal-oauth-routes.ts) start consent and handle the provider’s reply.
  [Session checks](personal-oauth-context.ts) bind the attempt to a member and silo.
- [Failures](personal-connection-failure.ts) report a
  [public reason](personal-connection.types.ts) and keep private details out of logs.

## How it connects

The browser starts the connection, then Tools coordinates the save and the account settings
show the result.

[Cookie helpers](../../../../../libs/auth/cookies/README.md) read the sign-in attempt
from the browser request. [Tools](../../../../../libs/tools/credentials/personal/README.md)
coordinates a save.
[Registration checks](../../../../../libs/tools/credentials/registration/README.md)
identify the reviewed tool. The [shared refusal](../../../../../libs/tools/credentials/registration/src/refusal.ts)
identifies the error the route reports when verification fails.
[Assistant consent](../../../../../libs/tools/credentials/consent/README.md) reads the
member's saved list without granting access to a newly connected account.
The [verification agent](../../../../../libs/agents/personal/verification/README.md)
can request only the approved identity check through Agent Gateway.
A failed check leaves the existing key active. The event contains a reference to the key.
The [key route’s interface](../../../../../libs/tools/accounts/main/src/options.types.ts)
lets it stage the submitted key. It has no operation to retrieve a saved key.
[Tool accounts](../../../../../libs/tools/accounts/README.md) handle OAuth consent
and completion. [Profile routes](../profiles/README.md) handle disconnection.

### Business logic

```mermaid
flowchart TD
  decision{"Did the key check pass?"} -->|Yes| yesPath["Continue linking the account"]
  decision -->|No| noPath["Keep the existing key active"]
```

- Only the original session, on the same site, can finish a sign-in attempt.
- Linking an account does not give an assistant access to it.

## How to run or test it

Start the [Server test services](../../../README.md). From the repository root,
check key verification and the browser’s return from the provider.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/credentials
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/oauth/personal-oauth-routes.test.ts
```
