# Personal setup pages and routes

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about assistants](../README.md) › Personal setup pages and routes

**Checking setup page names**

Receive page name → **Compare with shared list** → Return checked name

## What this is

After signing in or accepting an invitation, a member should reach their next unfinished
setup step. This package gives the website and server the same names for those steps. It
checks a page name but does not open the page or grant access.

## Where it fits

The server returns a page name, and the website checks it here before choosing a local
screen.

This package belongs to [assistant messages](../README.md).
[Personal onboarding](../../../agents/personal/onboarding/welcome/README.md)
chooses a page from the member’s saved records. [Server](../../../../apps/server/src/onboarding/routes.ts)
checks access and returns that choice. The [Web entry check](../../../../apps/web/state/onboarding/entry.ts)
uses the page names here before opening a screen. [Progress](../progress/README.md)
uses the saved welcome states to recognise a survey reply.

```mermaid
flowchart LR
  web["Web<br/>entry check"] -->|asks for next page| server["Server<br/>onboarding"]
  server -.-> personal["Personal onboarding<br/>next page"]
  server -.->|register paths| paths["Onboarding routes"]
  web -.->|select path| paths
  web -.-> entry["Setup pages and welcome states"]
  personal -.-> entry
  progress["Progress<br/>saved survey"] -.-> entry
```

### Business logic

```mermaid
flowchart TD
  decision{"Recognised setup page name?"} -->|Yes| yesPath["Accept page name"]
  decision -->|No| noPath["Reject page name"]
```

- A web address is not accepted in place of a page name.
- The website and server use the same request addresses for the survey, instructions and
  welcome steps.
- The website and server share four names for the state of a saved welcome conversation.

## What it is responsible for

- Recognise the next setup page after sign-in or an accepted invitation.
- Name the four states of a saved welcome conversation.
- Give Web and Server matching routes for survey, persona and welcome requests.
- Encode a receipt or revision identifier as one path segment.

## Processes it handles

A member signs in with a persona still to approve. Server returns `persona`
and Web opens the local review screen. A URL in place of that name fails the
check. Web fetches the [current draft](../persona/README.md) separately.

## How to run or test it

Read the [next setup page](src/entry.ts) before opening a form.

```ts
import { onboardingEntrySchema } from '@opencrane/protocol-agents-onboarding/entry';

const page = onboardingEntrySchema.parse({ next: 'survey' });
```

Run these commands from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-agents-onboarding
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test
```

## Where to read more

See the [routes and reply fields](README.robot.md), [source guide](src/README.md),
[page examples](test/README.md) and [domain map](../../../../docs/architecture/areas.md).
