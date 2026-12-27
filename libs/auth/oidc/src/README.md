# OpenID Connect client

Server uses this code to verify a sign-in before it saves a session.

## What it is responsible for

Prepare and verify provider requests. Keep the local path safe for the browser.

## Main files

The [client](oidc-client.ts) handles discovery, sign-in and sign-out.
The [redirect types](oidc-client.types.ts) describe the checks kept between
requests. The [return path](return-to.ts) stays on the same website.

## How it connects

[Server routes](../../../../apps/server/src/auth/routes.ts) provide settings
and the values from the [protected flow cookie](../../main/src/flow.ts).
The [session](../../main/src/session.ts) records the verified identity.
Membership and resource permissions remain separate.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/auth-oidc` from the root.
See the [provider tests](../test/README.md).
