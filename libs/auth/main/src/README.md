# Authentication implementation

A browser session and an assistant computer need different proof of identity. This code issues and
checks that proof for each caller.

## What it is responsible for

Handle the sign-in round trip, protect the session cookie and check the intended audience and
lifetime of signed tokens.

## Main files

- [Computer summaries](computer-summary.ts) check turn ownership and replay a request to
  control the desktop. The Server reads the same phases before accepting a pause.
- [command-capability.ts](command-capability.ts) checks that a signed pass covers the exact command, silo and intended recipient.
- [`config.ts`](config.ts) checks sign-in settings, including the optional public provider name.
- [credentials.ts](credentials.ts) checks the saved computer and model choice before signing a turn pass.
- [`flow.ts`](flow.ts) coordinates sign-in with the identity provider.
- [`oidc-client.ts`](oidc-client.ts) checks the provider reply against the
  [details saved when sign-in began](oidc-client.types.ts).
- [`return-to.ts`](return-to.ts) checks where the browser may go after signing in.
- [`session.ts`](session.ts) reads and protects the signed-in session.
- [request-session.ts](request-session.ts) selects a session from the request cookies.
- [`storage-lease.ts`](storage-lease.ts) checks the short-lived keys for object storage.
  Only the [three storage readers](../README.robot.md#storage-credentials) can request them.
- [`tokens.ts`](tokens.ts) issues and verifies short-lived access tokens.

## How it connects

The [server](../../../../apps/server/README.md) handles browser requests. The [permissions
library](../../../authz/README.md) decides whether the verified identity can act on a resource.

See the [auth guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/auth/main
```
