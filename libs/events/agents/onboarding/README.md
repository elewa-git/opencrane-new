# Personal onboarding records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Agent event checks](../README.md) › Personal onboarding records

**Checking saved setup records**

Receive setup record → **Check contents and owner** → Return checked record

## What this is

Members can return to setup later, so their saved answers must still be readable and
correct. This package gives services one shared set of checks for survey answers, assistant
instructions and welcome records. It does not open screens or grant access.

## Where it fits

Personal onboarding uses these checks before saving an answer, and the event registry uses
them when a service reads it back. Data that does not match the shared format fails the
check.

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

### Business logic

- The browser form and saved records use the same survey choices and step numbers.
- A member must approve a specific version of the instructions before their assistant uses
  it.
- Each record must belong to the right member and come from that member or the worker that
  confirms the final answer.
- The package can check whether encrypted data has changed without being able to read it.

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
