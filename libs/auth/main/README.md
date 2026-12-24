# Auth

## What this is

Sign-in and short-lived [access passes](../../../GLOSSARY.md#access-token) for people
and [computers](../../../GLOSSARY.md#computer). This library checks sign-in with
[Zitadel](../../../GLOSSARY.md#zitadel-sign-in-service) and keeps the person's session
in a protected browser cookie. It also makes passes for each assistant's computer
and for each reply in a chat, so those requests can be checked.
It signs a separate short-lived pass for linking a member’s ChatGPT account.
It can also make scanner passes tied to a trusted service and its silo, and check
short-lived storage credentials shared by the package and upload server.

## Where it fits

This shared library is used by [apps/server](../../../apps/server/README.md), the back
end, [apps/ops](../../../apps/ops/README.md), the background workers, and
[libs/models](../../models/README.md), the AI access library.
It checks identity; [libs/authz](../../authz/README.md) decides what a signed-in person
may do. It reads saved computer records to check computer and chat passes.
It uses the shared session settings when signing a chat pass.

```mermaid
flowchart LR
  package["infra/package<br/>packaged installation"] -->|checks storage credentials| auth["libs/auth<br/>sign-in and service passes"]
  server["apps/server<br/>back end"] -.->|reads the public sign-in label and checks sign-in and passes| auth
  ops["apps/ops<br/>background workers"] -.-> auth
  models["libs/models<br/>AI access and spending"] -.-> auth
  auth -->|signs people in| zitadel["Zitadel<br/>sign-in service"]
  auth -.->|reads computer control, closure and turn choices| store["libs/event-store<br/>saved event log"]
  auth -.->|reads session settings| events["libs/events<br/>event formats and session settings"]
```

## What it is responsible for

- Give Account the public sign-in service name that the operator chose.
- Send a person to Zitadel and check its sign-in response, including the signed
  email and whether Zitadel verified it.
- Keep personal tool sign-in handoffs, signed-in sessions and sign-ins in progress in encrypted cookies.
- [Read the session](src/request-session.ts) for a browser request. The route checks
  membership and whether a write came from the expected website.
- Check that the person belongs to this [silo](../../../GLOSSARY.md#silo)'s organisation
  and has signed in recently enough for a sensitive action.
- Keep return links on the same website and end the Zitadel browser session at sign-out.
- [Verify signed commands](src/command-capability.ts) for spending limits, provider checks
  and personal ChatGPT links. Models checks what the member may do.
- Sign and check brief passes for computers, chat turns and memory calls. A chat
  turn is one message and the assistant's reply. Check work passes against the saved
  computer state and the matching turn. Mark a personal plan choice without sharing the account reference.
- Stop new AI work while a person is taking control of an assistant's computer,
  using saved records alone. Sign separate stop requests that cannot authorise AI calls.
- Read the saved writer lease and closure separately from computer readiness.
  Keep an unproved end's requested reason separate from a proved end reason.
- Make one-minute passes for a computer to reach an approved outside service.
  The gateway issues them to the trusted bridge for supervised web requests.
- Check the shape and expiry of short-lived storage credentials before use.
- Make scanner passes for a configured server or image worker, and check the
  service, silo, purpose and request. Scanner connections do not use them yet.

## Processes it handles

1. **A person signs in.** The server gets a sign-in link and sends the browser to
   Zitadel. The library checks the response and prepares a protected session cookie.
   On HTTPS, the browser restricts this cookie to the whole website at that host.
2. **A person signs out.** The server clears the cookie and sends the browser to
   Zitadel to end its session.
3. **A person confirms a sensitive action.** If their sign-in is too old, the
   server asks them to sign in again before continuing.
4. **An assistant replies.** A worker gives a ready computer its pass. The server
   gives each chat turn a separate pass.
   The models process checks both before allowing an AI call.
5. **A service prepares a scan.** The library can give a configured server a pass
   for an upload, or an image worker a pass for an image. A checker needs only the
   public keys and the trusted service settings. Each pass lasts two minutes.

## How to run or test it

Sign-in tests use the same patched Fastify HTTP server as the back end.
Tests can build signed-in request headers with `sessionCookie` from
`@opencrane/auth/testing`, using named overrides for the person's details.

```sh
nice -n 10 npm test -- libs/auth
nice -n 10 npm run typecheck -w libs/auth/main
```

A small example checks that a return link stays on this website:

```ts
import { sanitizeReturnTo } from '@opencrane/auth';

const returnPath = sanitizeReturnTo('https://outside.example/');
```

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [README.robot.md](README.robot.md): settings, pass contents, security rules and detailed tests.
- [The server](../../../apps/server/README.md) uses the sign-in flow and cookie.
- [Permissions](../../authz/README.md): what a signed-in person may do.
- [The glossary](../../../GLOSSARY.md#access-token) explains access passes.
