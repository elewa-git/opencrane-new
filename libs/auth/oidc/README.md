# Browser sign-in with OpenID Connect

## What this is

Verify browser sign-in with the organisation’s OpenID Connect provider.
OpenID Connect (OIDC) lets a member use the same account they use at work.
The provider tells OpenCrane who signed in. Server still has to check
whether that person belongs to the organisation and may use each resource.

## Where it fits

[Server](../../../apps/server/src/auth/README.md) owns the sign-in routes.
This [Auth](../README.md) package runs inside Server and uses `openid-client`
to contact [Zitadel](../../../GLOSSARY.md#zitadel-sign-in-service) or another
configured provider. [Sessions](../main/README.md) checks the organisation
settings and protects the browser cookies. The provider exchange needs no
database or separate OpenCrane service.

```mermaid
flowchart LR
  browser["Browser"] -->|sign in or out| server["Server<br/>Auth routes"]
  server -.-> oidc["Auth<br/>OpenID Connect"]
  server -.-> session["Auth<br/>Settings and cookies"]
  oidc -.-> session
  oidc -->|discover and verify| provider["Identity provider"]
```

## What it is responsible for

- Build a sign-in link and record the values Server needs to check the reply.
- Match the response to that sign-in and verify who signed in and when.
- Keep the browser on this website after sign-in.
- Tell Server when the account belongs to another organisation without naming it.
- Find the provider’s sign-out page when the current session supports it.

## Processes it handles

A signed-out member follows a link to a conversation. Server remembers the
local path in a protected cookie. On return, this library checks the provider’s
reply and gives Server the verified identity for the session. Server checks
access to the conversation before sharing any messages.

When the person signs out, Server ends the local session even if the provider
is unavailable.

## How to run or test it

Keep a local link such as `/workspace`. A link to another website returns `/`.

```ts
import { sanitizeReturnTo } from '@opencrane/auth-oidc/return-to';

const returnPath = sanitizeReturnTo('/workspace');
```

Run from the repository root with the [local provider](../../../tests/fixtures/auth/README.md).

```sh
nice -n 10 npm run typecheck -w @opencrane/auth-oidc
nice -n 10 npx vitest run --maxWorkers=1 libs/auth/oidc/test
```

## Where to read more

See the [exchange details](README.robot.md), [client guide](src/README.md),
[test guide](test/README.md) and [identity map](../../../docs/architecture/areas.md#identity).
