# Authentication implementation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Main](../README.md) › Authentication implementation

**Settings and shared code for sign-in**

Read the sign-in settings → **Check them** → Use them for sign-in and sessions

Sign-in needs settings that name the allowed provider and organisation. This code checks
those settings and supplies the codec shared within Auth.

## What it is responsible for

Check sign-in settings and supply the shared codec. Flow keeps the sign-in details between
requests, Sessions protects the session cookie, and Tokens checks the intended audience and
lifetime of signed tokens.

## Main files

- [`config.ts`](config.ts) checks sign-in settings, including the optional public provider name.
- [`codec.ts`](codec.ts) contains the shared codec.

The other Auth libraries own these related files.

- [`flow.ts`](../../flow/src/flow.ts) in Flow protects the sign-in details for the
  [OpenID Connect client](../../oidc/src/README.md).
- [`session.ts`](../../sessions/src/session.ts) in Sessions reads and protects the signed-in session.
  It uses the [header helpers](../../cookies/src/README.md) to collect candidate values.
- [request-session.ts](../../sessions/src/request-session.ts) in Sessions selects a session from the request cookies.
- [Computer summaries](../../computers/src/computer-summary.ts) in Computers check turn ownership and replay a request to
  control the desktop. The Server reads the same phases before accepting a pause.
- [credentials.ts](../../computers/src/credentials.ts) in Computers checks the saved computer and model choice before signing a turn pass.
- [command-capability.ts](../../tokens/src/command-capability.ts) in Tokens checks that a signed pass covers the exact command, silo and intended recipient.
- [`tokens.ts`](../../tokens/src/tokens.ts) in Tokens issues and verifies short-lived access tokens.

## How it connects

The [server](../../../../apps/server/README.md) handles browser requests. The [permissions
library](../../../authz/README.md) decides whether the verified identity can act on a resource.

See the [auth guide](../README.md) for the wider context.

### Business logic

- Tokens checks each signed pass for its intended recipient and lifetime.
- Tokens accepts a signed command only for the exact action and silo it was issued for.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/auth/main
```
