# Survey changes and approvals

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Agents](../../../README.md) › [Personal agents](../../README.md) › [Personal onboarding](../README.md) › Survey changes and approvals

**Joining an organisation**

Open the survey → **Save answers and approve instructions** → Start the welcome

## What this is

Members use a short survey to shape how their personal assistant helps them, and they may
change their mind along the way. This package checks and saves each answer, edit, restart
and approval. If the connection drops, sending the same change again is safe.

## Where it fits

Server passes in the signed-in member's change, and the survey asks Persona to prepare the
draft they will review.

[Server](../../../../../apps/server/src/onboarding/README.md) supplies the authenticated
member. [Protocol](../../../../protocol/agents/survey/README.md) checks the request fields.
The handler compares [saved progress](../main/README.md) and asks
[Persona](../persona/README.md) to prepare the draft.

```mermaid
flowchart LR
  server["Server"] -.->|submit change| survey["Survey commands"]
  survey -.->|check generation| history["Onboarding history"]
  survey -.->|prepare draft| persona["Persona"]
  survey -.->|save one change| append["Onboarding write"]
  append -.->|append once| events["Event store"]
  append -.->|confirm the receipt| history
```

### Business logic

```mermaid
flowchart TD
  decision{"Retry matches the saved change?"} -->|Yes| yesPath["Return the earlier result"]
  decision -->|No| noPath["Report a conflict"]
```

- Each change must suit both the page it came from and the member's current step.
- Editing an earlier answer clears the later steps from current progress, so the member
  works through them again.
- A retry must match the saved fields and list order, and a different answer under the same
  identifier is a conflict.
- Answers and revisions are protected with the member's personal keys, and access is checked
  again just before saving.

## What it is responsible for

Check the operation against the route and the current step. Protect answers and revisions with
personal keys. Recheck access before appending to the personal stream in NATS JetStream.

## Processes it handles

An edit clears later steps from current progress. A retry with the same command identifier
must match the previously saved fields and list order. A different answer with that identifier
is a conflict.

## How to run or test it

Run from the repository root. The integration tests need NATS and a disposable PostgreSQL database.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents-personal-onboarding-survey
nice -n 10 npx vitest run apps/server/test/survey/survey-http.test.ts
```

```ts
import { surveyCommand } from '@opencrane/agents-personal-onboarding-survey/commands';
import type { OnboardingOptions } from '@opencrane/agents-personal-onboarding/options';
import { surveyCommandSchema } from '@opencrane/protocol-agents-survey/commands';

function restart(options: OnboardingOptions, memberId: string, commandId: string,
  generation: number, expectedPosition: number)
{
  const request = { operation: 'restart', commandId, generation, expectedPosition };
  const input = surveyCommandSchema.parse(request);
  return surveyCommand(options, memberId, input);
}
```

## Where to read more

- [Personal onboarding](../README.md) shows the member journey and the other packages.
- [Source guide](src/README.md) identifies the code to change.
- [Implementation details](README.robot.md) describe the checks and their limits.
