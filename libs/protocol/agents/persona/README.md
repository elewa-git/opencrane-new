# Persona review messages

## What this is

Check the persona a member can review and the receipts for changes to it.
A persona is a private description of how the personal assistant should
help the member. An edit in another browser can make a draft out of date
while the member is reading it.

## Where it fits

These [assistant messages](../README.md) run in memory.
[Web](../../../../apps/web/state/onboarding/persona/README.md) checks
replies from [Server](../../../../apps/server/src/onboarding/routes.ts).
[Personal onboarding](../../../agents/personal/onboarding/README.md)
checks access and records the change. The checks here need only the numbers
of the completed steps from [Onboarding](../onboarding/README.md).

```mermaid
flowchart LR
  web["Web<br/>persona review"] -->|asks for a revision| server["Server<br/>onboarding"]
  server -.-> personal["Personal onboarding"]
  web -.-> messages["Persona<br/>revision and approval checks"]
  messages -.-> survey["Survey<br/>save confirmation"]
  messages -.-> ids["Event fields<br/>record IDs"]
  messages -.-> progress["Onboarding<br/>step numbers"]
```

## What it is responsible for

- Recognise the current revision and check the text returned for review.
- Compare the selected revision with the most recent survey.
- Distinguish a new draft, an approval and a restart of the survey.

## Processes it handles

A member opens a draft. Another device then restarts the survey. The draft
can still have the expected number and ID, but the survey generation has
changed. Web checks all three values before offering approval again.

## How to run or test it

Check the returned draft before comparing it with a selection.

```ts
import { personaDetailSchema } from '@opencrane/protocol-agents-persona';

const draft = personaDetailSchema.parse(reply);
```

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-agents-persona
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/persona/test
```

## Where to read more

See the [reply fields](README.robot.md), [source guide](src/README.md),
[review examples](test/README.md) and [survey commands](../survey/README.md).
