# Auth

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Auth](../README.md) › Main

**Settings and shared code for sign-in**

Read the sign-in settings → **Check them** → Use them for sign-in and sessions

## What this is

Someone uploading a file and an assistant replying in a chat both need to prove who they
are. This library checks the sign-in settings and supplies the codec shared within Auth.
Separate libraries handle [sign-in in progress](../flow/README.md),
[browser sessions](../sessions/README.md), [computer credentials](../computers/README.md)
and [short-lived passes](../tokens/README.md). Authz checks permission to act.

## Where it fits

```mermaid
flowchart LR
  server["apps/server<br/>member requests"] -.->|checks sessions| sessions["libs/auth/sessions<br/>browser sessions"]
  server -.->|protects sign-in details| flow["libs/auth/flow<br/>sign-in in progress"]
  ops["apps/ops<br/>background workers"] -.->|issues computer passes| tokens["libs/auth/tokens<br/>short-lived passes"]
  models["libs/models<br/>AI access checks"] -.->|reads computer status| computers["libs/auth/computers<br/>computer credentials"]
  files["File and image clients"] -.->|request scanner passes| tokens
  server -.-> oidc["OpenID Connect<br/>Provider exchange"]
  oidc -.-> main["libs/auth/main<br/>settings and shared codec"]
  sessions -.-> main
  sessions -.-> cookies["Cookie headers"]
  server -.-> cookies
  computers -.-> records["Event Store and Events<br/>computer history and chat session rules"]
```

### Business logic

- Sessions accepts a session only for an allowed provider and organisation, and a sensitive
  action needs a recent enough sign-in.
- Computers stops new AI work while a person is taking control of the assistant's computer.
  A stop request cannot authorise AI calls.
- A pass from Tokens for reaching an approved outside service lasts one minute and goes to
  the trusted bridge that handles supervised web requests.

<details>
<summary>Technical details</summary>

Auth covers sign-in and short-lived [access passes](../../../GLOSSARY.md#access-token) for people
and [computers](../../../GLOSSARY.md#computer). After the
[OpenID Connect client](../oidc/README.md) verifies sign-in, [Sessions](../sessions/README.md)
keeps the person’s session in a protected browser cookie.
[Tokens](../tokens/README.md) makes passes for each assistant's computer
and for each reply in a chat, so those requests can be checked.
It signs a separate short-lived pass for linking a member’s ChatGPT account.
It also makes scanner passes tied to a trusted service and its silo.

[Auth](../README.md) handles [identity](../../../docs/architecture/areas.md#identity).
When a member uploads a file, [Server](../../../apps/server/src/files/routes.ts)
asks [the session reader](../sessions/src/request-session.ts) to check the browser cookie.
The [header helpers](../cookies/README.md) preserve every value for that check.
The route still checks membership and access to the conversation.
[Authz](../../authz/README.md) handles permissions.

[Ops](../../../apps/ops/src/worker.ts) uses Tokens to issue short-lived
passes for assistant computers. [Models](../../models/README.md) checks which
computer is active. [Computer summaries](../computers/src/computer-summary.ts) let Server check
who can take control of a desktop and whether the assistant may resume work.
[Computers](../computers/README.md) uses the saved computer history and shared chat rules when
checking a pass. It reads the plan reference from
the [posted message](../../events/conversations/turns/src/messages.ts).

</details>

## What it is responsible for

Main has two responsibilities.

- Check the sign-in settings, including the allowed provider and organisation, and give
  Account the public sign-in service name that the operator chose.
- Supply the codec shared within Auth.

[Flow](../flow/README.md) and [Sessions](../sessions/README.md) handle browser sign-in.

- Keep personal tool sign-in handoffs, signed-in sessions and sign-ins in progress in encrypted cookies.
- [Read the session](../sessions/src/request-session.ts) for a browser request. The route checks
  membership and whether a write came from the expected website.
- Check that the person belongs to this [silo](../../../GLOSSARY.md#silo)'s organisation
  and has signed in recently enough for a sensitive action.

[Computers](../computers/README.md) checks saved computer activity.

- Check work passes against the saved computer state and the matching turn. Mark a personal
  plan choice without sharing the account reference.
- Stop new AI work while a person is taking control of an assistant's computer,
  using saved records alone.
- Read the saved writer lease and closure separately from computer readiness.
  Keep an unproved end's requested reason separate from a proved end reason.

[Tokens](../tokens/README.md) issues and verifies short-lived passes.

- [Verify signed commands](../tokens/src/command-capability.ts) for spending limits, provider checks
  and personal ChatGPT links. Models checks what the member may do.
- Sign and check brief passes for computers, chat turns and memory calls. A chat
  turn is one message and the assistant's reply.
- Sign separate stop requests that cannot authorise AI calls.
- Make one-minute passes for a computer to reach an approved outside service.
  The gateway issues them to the trusted bridge for supervised web requests.
- Give the [file client](../../files/scanning/src/scanner.ts) a pass for one upload
  or the [image client](../../tools/images/malware/src/image-client.ts) a pass for one
  image part. Both send the pass over HTTPS. Check the service, silo, purpose and
  request identifier before accepting a pass.

## Processes it handles

1. **A person signs in.** The server gets a sign-in link and sends the browser to
   Zitadel. The OpenID Connect client checks the response. Flow protects the sign-in
   in progress and Sessions protects the session cookie.
   On HTTPS, the browser restricts this cookie to the whole website at that host.
2. **A person signs out.** The server clears the cookie and sends the browser to
   Zitadel to end its session.
3. **A person confirms a sensitive action.** If their sign-in is too old, the
   server asks them to sign in again before continuing.
4. **An assistant replies.** A worker gives a ready computer its pass. The server
   gives each chat turn a separate pass.
   The models process checks both before allowing an AI call.
5. **A service prepares a scan.** Tokens can give a configured server a pass
   for an upload, or an image worker a pass for an image. A checker needs only the
   public keys and the trusted service settings. Each pass lasts two minutes.

## How to run or test it

Sign-in tests use the same patched Fastify HTTP server as the back end.
Integration helpers belong to [the Auth fixtures](../../../tests/fixtures/auth/README.md).
Their [sign-in helpers](../../../tests/fixtures/auth/test/fixtures.ts) include `sessionCookie`
from `@opencrane/auth-fixture`, which builds signed-in request headers using named overrides
for the person's details.

```sh
nice -n 10 npm test -- libs/auth
nice -n 10 npm run typecheck -w libs/auth/main
```

Sessions can check whether a valid session began with a recent sign-in. This example
requires a sign-in during the last five minutes.

```ts
import { isAuthTimeRecent } from '@opencrane/auth-sessions';

const signIn = new Date('2026-01-10T08:00:00Z');
const check = new Date('2026-01-10T08:01:00Z');
const secondsPerMinute = 60;
const fiveMinutes = 5 * secondsPerMinute;
const authTime = signIn.getTime() / 1000;
const session = {
  sub: 'member', orgId: 'workspace', roles: [],
  authTime, exp: authTime + fiveMinutes,
};
const recent = isAuthTimeRecent(session, fiveMinutes, check);
```

Server [clears the local cookie](../cookies/README.md#how-to-run-or-test-it)
when the person signs out.

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [The technical guide](README.robot.md) covers settings, pass contents, security rules and detailed tests.
- [The server](../../../apps/server/README.md) uses the sign-in flow and cookie.
- [The permissions guide](../../authz/README.md) explains what a signed-in person may do.
- [The glossary](../../../GLOSSARY.md#access-token) explains access passes.
