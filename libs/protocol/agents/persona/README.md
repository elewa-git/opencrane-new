# Persona review messages

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about assistants](../README.md) › Persona review messages

**Setting up a personal assistant**

Finish the welcome survey → **Review and approve the draft persona** → Move on to the welcome chat

## What this is

A persona is a private description of how a personal assistant should help someone. A member
might be reading a draft on a laptop when a restart on their phone makes it out of date.
These checks make sure the draft on screen still belongs to the current survey before the
member can approve it.

## Where it fits

The website runs these checks on replies from the server, while the personal onboarding
service checks access and records the change.

These [assistant messages](../README.md) run in memory.
[Web](../../../../apps/web/state/onboarding/persona/README.md) checks
replies from [Server](../../../../apps/server/src/onboarding/routes.ts).
[Personal onboarding](../../../agents/personal/onboarding/README.md)
checks access and records the change. The checks here need only the numbers
of the completed steps from [Progress](../progress/README.md).

```mermaid
flowchart LR
  web["Web<br/>persona review"] -->|asks for a revision| server["Server<br/>onboarding"]
  server -.-> personal["Personal onboarding"]
  web -.-> messages["Persona<br/>revision and approval checks"]
  messages -.-> survey["Survey<br/>save confirmation"]
  messages -.-> ids["Event fields<br/>record IDs"]
  messages -.-> progress["Progress<br/>step numbers"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Draft still current?"} -->|Yes| yesPath["Offer approval"]
  decision -->|No| noPath["Withhold approval"]
```

- Approval is offered only when the draft's ID, number and survey generation all match the
  current ones.
- Restarting the survey makes an earlier draft out of date, even if its ID and number still
  look right.
- A new draft, an approval and a survey restart each have a distinct receipt, so the website
  can tell which change was saved.
- Review needs only the numbers of the completed steps, so the survey answers can stay out
  of the reply.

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
