# Personal onboarding records

## What this is

Check the private survey, persona and welcome records saved for each member.
A member can approve a particular version of the assistant instructions,
called a persona, before using it in a turn.

## Where it fits

[Personal onboarding](../../../agents/personal/onboarding/README.md) handles
commands. [Survey requests](../../../protocol/agents/survey/README.md) use the same
answer fields. The [event registry](../../main/README.md) checks the saved
records when another service reads them.

```mermaid
flowchart LR
  requests["Survey requests"] -.-> checks["Onboarding records"]
  commands["Personal onboarding"] -.-> checks
  registry["Event registry"] -.-> checks
  checks -.-> text["Memory text"]
  checks -.-> ids["Conversation identifiers"]
```

## What it is responsible for

- Share the choices and step numbers with the browser form.
- Check all four survey steps and the record of a restart or skip.
- Check the encrypted bytes against the saved digest without a private key.
- Match the recorded subject and writer to the member or the completion worker.

## Processes it handles

A member can save an answer and return later. The command checks the answer
before encrypting it. On replay, this package checks the saved bytes and
their owner. The worker confirms the last welcome answer in a separate event.
The package makes no service calls and holds no keys.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-agents-onboarding
nice -n 10 npx vitest run --maxWorkers=1 tests/events/people/test/survey.test.ts
```

Check an answer before saving it.

```ts
import { surveyAnswersSchema } from '@opencrane/events-agents-onboarding';

const answer = surveyAnswersSchema.safeParse({ step: 4, tasks: [], ownTask: null });
```

## Where to read more

- [Saved records](README.robot.md) describe the limits, writer and subject.
- [Source guide](src/README.md) links the event definitions and byte checks.
- [Agent events](../README.md) lists the other assistant records.
