# Welcome survey answers

## What this is

Check the saved answers returned by the welcome survey.
A person can leave setup and return later. The website needs to recognise
which answer belongs to each step before it fills in the form.

## Where it fits

This package belongs to [Protocol for assistants](../README.md).
The [main Protocol package](../../main/src/index.ts) gives the
[survey screen](../../../../apps/web/src/app/features/agents/welcome/README.md)
the same checks through `@opencrane/protocol`. They use Zod, a library that
checks the fields in a value. They run in the browser without a separate
service or database connection.

[Server](../../../../apps/server/src/onboarding/routes.ts) checks access and
returns progress. [Personal onboarding](../../../agents/personal/onboarding/README.md)
works out which answers still apply from the member’s saved events in NATS JetStream.
Web can rebuild the form from that reply after a reload.

```mermaid
flowchart LR
  web["apps/web<br/>welcome survey"] -->|asks for progress| server["apps/server<br/>onboarding route"]
  web -.-> main["protocol/main<br/>public message checks"]
  main -.-> answers["protocol/agents/onboarding<br/>saved survey answers"]
  answers -.-> zod["Zod<br/>field checks"]
```

## What it is responsible for

- Check progress, including the next step and when each answer was saved.
- Check that the step number matches the answer.
- Recognise the name, pronouns, work description and group IDs.
- Check writing preferences and task choices against the options the form understands.
- Distinguish a deliberately omitted answer from a missing field.
- Describe the command fields for saving a step or skipping the survey.
- Check a name suggestion and recognise an uncertain save reply.

## Processes it handles

**A person resumes setup.** The server returns a saved name and a blank
pronoun choice. The name check accepts `null` for the pronouns, and the form
shows the saved name with the optional field empty.

**A task is unfamiliar.** The task check rejects the answer if any chosen
task is unknown. The form leaves the tasks empty. Reopening the survey
never sends another save.

**A save reply is incomplete.** The survey keeps the command ID and checks
the outcome with the server. Only a confirmed result allows the survey to
continue. Checking that result never submits another answer.

## How to run or test it

Run these commands from the repository root. The [contract tests](../../main/test/survey.test.ts)
use the same public exports as the website.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-agents-onboarding
nice -n 10 npx vitest run libs/protocol/main/test/survey.test.ts
```

This example gives a successful result with the original name and no pronouns.

```ts
import { savedName } from '@opencrane/protocol';

const answer = savedName.safeParse({ step: 1, preferredName: 'Jo', pronouns: null });
```

## Where to read more

- [Answer formats](README.robot.md) lists the fields the browser checks.
- [Implementation](src/README.md) links the checks to their public names.
- [The domain map](../../../../docs/architecture/areas.md) explains who owns assistant setup.
- [Why JetStream holds the event log](../../../../docs/adr/0001-event-store-nats-jetstream.md)
  explains how the server can read saved answers again.
