# Welcome survey answers

## What this is

Check welcome survey answers and changes to the survey or persona.
A member can return to a draft after signing out. The browser needs to
recognise each saved answer before it can fill in a form again.

## Where it fits

These [assistant messages](../README.md) run in memory. The
[Web survey store](../../../../apps/web/state/onboarding/survey/README.md)
reads saved answers while [onboarding progress](../onboarding/README.md)
checks the order of the steps. [Personal onboarding](../../../agents/personal/onboarding/README.md)
checks who may make a change before saving it in the event log.

```mermaid
flowchart LR
  web["Web<br/>survey drafts"] -.-> fields["Survey<br/>saved answers"]
  progress["Onboarding<br/>progress"] -.-> fields
  agent["Personal onboarding"] -.-> command["Survey<br/>change requests"]
  command -.-> events["Events<br/>answer and ID rules"]
  fields -.-> choices["Events<br/>saved survey choices"]
```

## What it is responsible for

- Read a name, work details, writing preferences or tasks for the matching step.
- Recognise the result of a save even if the member checks it later.
- Check the command ID and expected position for a change to the survey or persona.

## Processes it handles

A member leaves the pronoun field blank. The server returns the preferred
name with `null` for pronouns. The name check accepts that answer and Web can
restore the name. If the answer belongs to another step, Web leaves the form
empty so the person can correct it.

## How to run or test it

Read an answer with the validator for its step.

```ts
import { savedName } from '@opencrane/protocol-agents-survey';

const answer = savedName.parse({ step: 1, preferredName: 'Jo', pronouns: null });
```

Run the [progress and answer tests](../onboarding/test/README.md) from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-agents-survey
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test/survey.test.ts
```

## Where to read more

See the [answer formats](README.robot.md), [source guide](src/README.md)
and [saved event checks](../../../events/agents/onboarding/README.robot.md).
