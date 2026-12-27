# Sign-in and first ownership

## What this is

Read sign-in details and the result of claiming the first owner account.
A missing reply and a signed-out reply call for different messages.

## Where it fits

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
