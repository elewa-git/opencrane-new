# OpenID Connect client

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Browser sign-in with OpenID Connect](../README.md) › OpenID Connect client

**Signing in to OpenCrane**

Start sign-in from Server → **Verify the provider's reply** → Save the signed-in session

Before Server can save a session, it needs trustworthy confirmation of who signed in. This
code prepares the request to the organisation's provider, checks the reply and handles
signing out with the provider.

## What it is responsible for

Prepare and verify provider requests. Keep the local path safe for the browser.

## Main files

The [client](oidc-client.ts) handles discovery, sign-in and sign-out.
The [redirect types](oidc-client.types.ts) describe the checks kept between
requests. The [return path](return-to.ts) stays on the same website.

## How it connects

[Server routes](../../../../apps/server/src/auth/routes.ts) provide settings
and the values from the [protected flow cookie](../../flow/src/flow.ts).
The [session](../../sessions/src/session.ts) records the verified identity.
Membership and resource permissions remain separate.

### Business logic

```mermaid
flowchart TD
  decision{"Is the return path safe and local?"} -->|Yes| yesPath["The person goes to that page"]
  decision -->|No| noPath["The person goes to the home page"]
```

- The reply is checked against values kept from the original request.
- The return address must stay on the same website.
- Membership and resource permissions are checked separately after sign-in.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/auth-oidc` from the root.
See the [provider tests](../test/README.md).
