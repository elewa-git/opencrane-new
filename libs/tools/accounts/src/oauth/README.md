# OAuth sign-in

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [Source](../README.md) › OAuth sign-in

**Connecting an account by signing in**

Member chooses a service → **Match the reply and verify identity** → Save the connected account

When a member signs in at another service, the browser leaves and later returns with a
reply. That reply must belong to the attempt the member started. The sign-in code checks the
match, confirms the identity and then saves the account.

## What it is responsible for

Match the service’s reply to one sign-in attempt. Save the verified account
only after checking that the member and service still have access.
Record changes to the service’s sign-in settings so a routine cannot use an
account while its settings are changing.

## Main files

- [callback-path.ts](callback-path.ts) defines the path where Server expects the reply.
- [Saved consent](personal-oauth-handoff.validator.ts) checks the shape of the encrypted cookie’s contents.
- [Sign-in types](personal-oauth-context.types.ts) describe the session and the provider’s reply.
- [oauth-attempt.ts](oauth-attempt.ts) checks the server, callback and identity settings
  before requesting permissions for enabled, reviewed tools.
- [oauth-redirect.ts](oauth-redirect.ts) checks the address where the browser will return.
- [Sign-in actions](personal-oauth-actions.ts) start, finish or cancel consent and read its status.
- [oauth-start.ts](oauth-start.ts) records the request before returning a sign-in link.
- [oauth-exchange.ts](oauth-exchange.ts) sends one private request to the approved service.
- [oauth-identity.ts](oauth-identity.ts) checks the signed identity using the configured key.
- [oauth-failure.ts](oauth-failure.ts) keeps the cause of an error out of the reply.
- [oauth-callback.ts](oauth-callback.ts) checks the reply before accepting its code.
- [oauth-worker.ts](oauth-worker.ts) exchanges the code once or recovers the saved reply.
- [oauth-confirmation.ts](oauth-confirmation.ts) checks the verified identity and saves the account.
- [oauth-refresh-runtime.ts](oauth-refresh-runtime.ts) renews a selected personal account
  when due. Its [options](../options.types.ts) identify the account store, permissions
  and provider settings to check before a renewal. It takes only the store operations
  needed for renewal and the [profile lock](../personal-connection-setup.ts).
- [oauth-refresh.ts](oauth-refresh.ts) starts and claims one renewal attempt.
- [oauth-refresh-worker.ts](oauth-refresh-worker.ts) exchanges it once with the provider.
- [oauth-refresh-save.ts](oauth-refresh-save.ts) saves the verified replacement.
- [Local revocation](revoke-account.ts) checks the member and locks the current account.
  [Saved history](oauth-revoke.ts) identifies which generation to disconnect.
- [oauth-revoke-worker.ts](oauth-revoke-worker.ts) exercises provider revocation only in tests.
- [oauth-configuration-change.ts](oauth-configuration-change.ts) records the start and end of an edit.

## How it connects

Server's sign-in route identifies the member and calls these actions to start, finish or
cancel an attempt or read its status.

[Server](../../../../../apps/server/src/server.ts) identifies the callback.
The [route](../../../../../apps/server/src/integrations/personal/personal-oauth-routes.ts)
identifies the member. [Sign-in actions](personal-oauth-actions.ts)
check the saved attempt and confirm the account. Registration checks supply the
[endpoint](../../../credentials/registration/src/server.ts). Tool credentials supplies the
[settings checks](../../../credentials/oauth/src/oauth-configuration.ts) shared with renewal.
[Connection fields](../../../../events/connections/main/src/identifiers.ts) limit scopes
and check the saved session digest. [Secrets](../../../../secrets/README.md) keeps
the authorisation code and provider reply out of the event log. The
[sign-in interface](../options.types.ts) can read a private attempt.
Renewal needs separate access to the saved refresh token and the earlier token
that must remain available for revocation until expiry.
The [routine check](../../../../../apps/server/src/routines/restrictions/routine-company-preflight.ts)
refuses an unfinished settings change. The [Event Store](../../../../event-store/README.md)
keeps both records on the tool server’s stream.

[Account storage](../release/README.md) keeps access tokens private. A
[disconnection request](../../../../../apps/server/src/integrations/profiles/profile-revoke-route.ts)
blocks further use even if a renewal reply arrives later.

### Business logic

```mermaid
flowchart TD
  decision{"Does the reply match the attempt?"} -->|Yes| yesPath["Verify identity and access"]
  decision -->|No| noPath["Refuse the reply"]
```

- The account is saved only if the member and service still have access.
- A code is exchanged once. Recovery uses the saved reply.
- A routine cannot use an account while the service's sign-in settings are changing.
- Disconnection blocks further use even if a renewal reply arrives later. Provider
  revocation runs only in tests.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/connections/oauth/personal-oauth-routes.test.ts`
from the repository root with the local NATS and PostgreSQL fixtures.
Run `nice -n 10 npx vitest run apps/server/test/routines/company/routine-company-preflight.test.ts`
to check incomplete edits.
Run `nice -n 10 npx vitest run apps/server/test/connections/oauth/refresh/personal-oauth-refresh.test.ts`
to check renewal and local revocation.
