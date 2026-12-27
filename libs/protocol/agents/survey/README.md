# Welcome survey answers

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about assistants](../README.md) › Welcome survey answers

**Setting up a personal assistant**

Open the welcome survey → **Save or restore an answer** → Review the persona

## What this is

The welcome survey asks for a person's name, work details, writing preferences and tasks.
Someone may sign out partway through and expect their answers to be there later. These
checks recognise each saved answer before it goes back into a form, and check any request to
change it.

## Where it fits

The website uses the answer checks to refill forms, while the personal onboarding service
uses the command checks before saving a change.

These [assistant messages](../README.md) run in memory. The
[Web survey store](../../../../apps/web/state/onboarding/survey/README.md)
reads saved answers while [progress](../progress/README.md)
checks the order of the steps. [Personal onboarding](../../../agents/personal/onboarding/README.md)
checks who may make a change before saving it in the event log.

```mermaid
flowchart LR
  web["Web<br/>survey drafts"] -.-> fields["Survey<br/>saved answers"]
  progress["Progress<br/>saved steps"] -.-> fields
  agent["Personal onboarding"] -.-> command["Survey<br/>change requests"]
  command -.-> events["Events<br/>answer and ID rules"]
  fields -.-> choices["Events<br/>saved survey choices"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Answer belongs to this step?"} -->|Yes| yesPath["Restore the answer"]
  decision -->|No| noPath["Leave the form empty"]
```

- Each answer must belong to the step being restored, otherwise the form stays empty so the
  member can correct it.
- Pronouns may be left blank, and the preferred name is still restored.
- The result of a save can still be recognised when the member checks it later.
- Every change to the survey or persona needs a valid command ID and expected position.
- The onboarding service checks who may make a change before it is saved.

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

Run the [answer and command tests](test/README.md) from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-agents-survey
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/survey/test
```

## Where to read more

See the [answer formats](README.robot.md), [source guide](src/README.md)
and [saved event checks](../../../events/agents/onboarding/README.robot.md).
