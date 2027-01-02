# Sign-in and first ownership

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Identity replies](../README.md) › Sign-in and first ownership

**Setting up a new installation**

Person submits the installation code → **Web checks the ownership claim reply** → Show the next step or the reason

## What this is

The first person to set up an installation needs a clear answer when they claim the owner
account. Returning members also need to know whether they are still signed in. These checks
help Web tell a signed-out person from a reply that is missing or damaged.

## Where it fits

The session and claim stores in Web make the requests, use these checks on each reply and
choose what to display.

Web and Server use the same [Identity](../README.md) paths and rejection codes.
The [session and claim stores](../../../../apps/web/state/identity/README.md)
make HTTP requests and choose what to display. [Server](../../../../apps/server/README.md)
checks the session and decides whether to accept the installation code.
These checks read the reply in memory without contacting the identity provider.

```mermaid
flowchart LR
  browser["Web<br/>session and claim stores"] -->|checks sign-in or claims ownership| server["Server<br/>access checks"]
  browser -.-> sessions["Protocol<br/>sign-in paths and identity replies"]
  server -.->|refusal redirect| sessions
  sessions -.-> zod["Zod<br/>field checks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do the HTTP result and confirmation both show success?"} -->|Yes| yesPath["Show the next setup step"]
  decision -->|No| noPath["Do not confirm ownership"]
```

- A sign-in check reads the sign-in flag and drops unrelated personal details.
- A form that can suggest a display name needs the user field to be present in the reply.
- Web confirms a claim when the expected HTTP result and the server's confirmation are both
  present.
- Known refusal reasons let Web explain what happened.

## What it is responsible for

- Name the [sign-in pages and rejection codes](src/sign-in.ts) that Server and Web share.
- Check the sign-in flag without retaining unrelated personal details.
- Require the user field when a form can suggest a display name.
- Recognise the possible outcomes of a claim and the reasons Web can explain.

## Processes it handles

When a tab opens again, Web checks the sign-in flag. When a person sets
up an installation, Web also checks the name before suggesting it. A claim
needs both the expected HTTP result and the server's confirmation before
Web can show the next step.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-identity-sessions
nice -n 10 npx vitest run libs/protocol/identity/sessions/test
```

A signed-out reply includes a null user. Omitting the user would fail
this check.

```ts
import { sessionIdentitySchema } from '@opencrane/protocol-identity-sessions';

const session = sessionIdentitySchema.parse({ authenticated: false, user: null });
```

## Where to read more

- [Reply fields](README.robot.md) lists the required status and HTTP result.
- [Implementation](src/README.md) and [examples](test/README.md) describe malformed replies.
- [Protocol](../../README.md) lists the related checks for invitations and setup.
