# Auth

[OpenCrane](../../README.md) › [Libraries](../README.md) › Auth

**Signing in and proving identity**

Open a link while signed out → **Sign in through the organisation** → Check the return address

## What this is

OpenCrane has to know who is asking before it can act for them. People sign in through their
organisation, while an assistant's computer presents a short-lived pass. This step confirms
who or what is making the request, and a separate check decides what they may do.

## Where it fits

Server uses the result to run browser sessions, Ops issues passes to computers, and the
models process checks those passes before considering a call.

Auth implements the [Identity domain](../../docs/architecture/areas.md#identity).
The [main package](main/README.md) checks sign-in settings and supplies the shared codec.
[Flow](flow/README.md) protects a sign-in in progress.
[Sessions](sessions/README.md) protects and reads browser sessions.
[Computers](computers/README.md) checks saved computer activity and credentials.
[Tokens](tokens/README.md) issues and verifies short-lived passes.
[Cookie headers](cookies/README.md) let Server read and clear browser cookies.
[Server](../../apps/server/README.md) uses the [OpenID Connect client](oidc/README.md)
to verify sign-in with [Zitadel](../../GLOSSARY.md#zitadel-sign-in-service).
[Ops](../../apps/ops/src/worker.ts) issues computer passes.
The [workload keys package](workloads/README.md) defines their signature algorithm.

[People](../people/README.md) connects an account to the current membership.
[Authz](../authz/README.md) checks what that member may do.
[Models](../models/README.md) uses Auth to check the passes presented for a call.

```mermaid
flowchart LR
  server["apps/server<br/>browser requests"] -.-> auth["libs/auth<br/>identity and sessions"]
  ops["apps/ops<br/>computer setup"] -.-> auth
  models["libs/models<br/>model call checks"] -.-> auth
  auth -.-> keys["Workload keys<br/>token signatures"]
  server -.-> oidc["OpenID Connect"]
  oidc -.-> auth
  auth -.-> cookies["Cookie headers"]
  server -.-> cookies
  oidc -->|checks sign-in responses| login["Zitadel<br/>organisation sign-in"]
  auth -.-> store["libs/event-store<br/>saved computer activity"]
  server -.-> people["libs/people<br/>current membership"]
  server -.-> permission["libs/authz<br/>resource permissions"]
```

### Business logic

```mermaid
flowchart TD
  decision{"After sign-in, is the return address accepted?"} -->|Yes| yesPath["Return to that local page"]
  decision -->|No| noPath["Go to the home page"]
```

- After a successful sign-in, a person can return only to an accepted page on the same
  website, and a link to a different website falls back to the home page.
- An older sign-in may still be valid for browsing, yet Server can ask the person to sign in
  again before a sensitive change.
- An assistant's reply needs two passes, one for the computer and one for the turn, and both
  are checked against saved computer activity.
- Being recognised gives no permission by itself, since membership and access are checked
  separately.

## What it is responsible for

- Verify the sign-in response and keep the session in a protected browser cookie.
- Keep the return journey on the same website after sign-in.
- Check when the person last signed in before a sensitive action.
- Issue and check short-lived passes for a computer and each chat turn.

## Processes it handles

1. **A person opens a link while signed out.** Server remembers a local return
   path and sends the browser to Zitadel. After a successful sign-in the person
   can return to that page. A link to a different website falls back to the home page.
2. **A member confirms a sensitive change.** An older sign-in may still be valid
   for browsing. Server can ask the person to sign in again before continuing.
3. **An assistant starts a reply.** The computer presents its own pass and a
   separate pass for the turn. The models process checks them against the saved
   computer activity before considering the call.

## How to run or test it

Run from the repository root. The [return path tests](oidc/test/return-to.test.ts)
run locally without a sign-in service.

```sh
nice -n 10 npm run typecheck -w @opencrane/auth-oidc
nice -n 10 npx vitest run libs/auth/oidc/test/return-to.test.ts
```

A return path on the current site remains usable. Here the result is `/workspace`.

```ts
import { sanitizeReturnTo } from '@opencrane/auth-oidc/return-to';

const returnPath = sanitizeReturnTo('/workspace');
```

## Where to read more

- [Session and pass contracts](main/README.robot.md) describe settings and expiry.
- [The access pass guide](../../GLOSSARY.md#access-token) explains how a service identifies a caller.
- [The permission guide](../authz/README.md) describes how a signed-in request is authorised.
