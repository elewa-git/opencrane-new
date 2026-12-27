# Auth

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server entry points and requests](../README.md) › Auth

**Signing in to an organisation**

Choose to sign in → **Confirm who you are** → Return to a safe page

Before showing private chats, OpenCrane needs to know who is at the browser. This step sends
the person to the sign-in service, checks the identity that comes back and keeps their
session in an encrypted cookie. It also handles signing out.

## What it is responsible for

- Starts sign-in and returns the person to a safe page afterwards. If the request
  gives more than one destination or the welcome check fails, send them home.
- Checks the reply from [Zitadel](../../../../GLOSSARY.md#zitadel-sign-in-service), the sign-in service.
- Reports whether the browser has a valid session, with safe profile details.
- Handles a recent sign-in when a particular tool approval requires it.
- Closes this server's live browser connections for the signed-out cookie before contacting the sign-in service.
- Ends the local session and, when available, redirects the browser to end its sign-in service session too.

Sign-in details that are too large for a browser cookie receive a clear error. Recent sign-in for an approval must belong to the same account and browser session. Sign-out must come from this website and a valid organisation session. A refusal leaves cookies unchanged; if provider sign-out is unavailable, the page explains that only the OpenCrane session ended.

Session requests and live connections require the configured organisation. Production refuses extra sign-in identities. Development can allow named identities from another organisation, but that does not remove the organisation setting required by session requests. Logs leave out private callback details and credentials.

## Main files

| File | What it does |
| --- | --- |
| [session-sockets.ts](session-sockets.ts) | Tracks live browser connections by a one-way hash of their cookie and closes them on sign-out. |
| [routes.ts](routes.ts) | Handles sign-in, callbacks, sessions and sign-out. Defines the sign-out path for recovery. |

## How it connects

The website uses the session to recognise the person, and later requests still check access
to each chat or setting.

The [server](../../README.md) registers these requests for the
[website](../../../web/README.md). The [OpenID Connect client](../../../../libs/auth/oidc/README.md)
checks sign-in. [Auth](../../../../libs/auth/main/README.md) protects the contents
of each cookie. [Cookie helpers](../../../../libs/auth/cookies/README.md) prepare
the browser headers. [Members](../members/README.md) maps a valid session to a member.
The [shared sign-in contract](../../../../libs/protocol/identity/sessions/src/sign-in.ts)
names the reasons Server can send to the browser. Web chooses the wording.
The route still checks access to chats or organisation settings.

Browse [all server entry points and request handlers](../README.md).

### Business logic

- An unclear destination or failed welcome check sends the person home.
- A recent sign-in for a tool approval must use the same account and browser session.
- If the sign-in service cannot end its session, the page explains that only the OpenCrane
  session ended.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/identity/auth-flow.test.ts
```
