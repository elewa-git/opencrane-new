# Authentication implementation

A browser session and an assistant computer need different proof of identity. This code issues and
checks that proof for each caller.

## What it is responsible for

Keep the sign-in details between requests, protect the session cookie and check the intended audience and
lifetime of signed tokens.

## Main files

- [Computer summaries](computer-summary.ts) check turn ownership and replay a request to
  control the desktop. The Server reads the same phases before accepting a pause.
- [command-capability.ts](command-capability.ts) checks that a signed pass covers the exact command, silo and intended recipient.
- [`config.ts`](config.ts) checks sign-in settings, including the optional public provider name.
- [credentials.ts](credentials.ts) checks the saved computer and model choice before signing a turn pass.
- [`flow.ts`](flow.ts) protects the sign-in details for the
  [OpenID Connect client](../../oidc/src/README.md).
- [`session.ts`](session.ts) reads and protects the signed-in session.
  It uses the [header helpers](../../cookies/src/README.md) to collect candidate values.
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
