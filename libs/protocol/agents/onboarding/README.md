# Welcome progress

## What this is

Check the saved answers returned by the welcome survey.
A member can leave setup and return later. Web needs to recognise the next
page and the saved steps before it can fill in the form. A review or welcome
chat only needs the step numbers, so the checks can leave out private answers.

## Where it fits

The [route names](src/routes.ts) connect each Web store to the matching Server handler.
The store sends the request. Server checks the member before reading or changing a record.

This package belongs to [assistant messages](../README.md).
[Server](../../../../apps/server/src/onboarding/routes.ts) checks access.
[Personal onboarding](../../../agents/personal/onboarding/README.md) reads the
current survey from the event log. The [Web progress store](../../../../apps/web/state/onboarding/progress/README.md)
checks that reply in memory. The checks use [Survey](../survey/README.md)
for the content of each answer.

```mermaid
flowchart LR
  web["Web<br/>progress store"] -->|asks for progress| server["Server<br/>onboarding"]
  server -.-> personal["Personal onboarding<br/>saved changes"]
  server -.->|register paths| paths["Onboarding routes"]
  web -.->|select path| paths
  web -.-> checks["Onboarding<br/>progress and entry"]
  chat["Welcome chat"] -.-> checks
  review["Persona review"] -.-> checks
  checks -.-> survey["Survey<br/>answer fields"]
```

## What it is responsible for

- Recognise the next setup page after sign-in or an accepted invitation.
- Check the survey generation, position and order of the saved steps.
- Keep the step number if an answer needs to be corrected.
- Share the saved step numbers with [persona review](../persona/README.md) and welcome chat.

## Processes it handles

A member returns to the survey after another device has saved the name.
If Web can read that answer, it restores the fields. When the name cannot
be read, Web can still recognise the first step and offer a fresh draft.
An out-of-order step fails the whole progress check.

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

See the [reply fields](README.robot.md), [source guide](src/README.md),
[progress examples](test/README.md), [welcome chat](../welcome/README.md) and
[domain map](../../../../docs/architecture/areas.md).
