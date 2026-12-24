# Welcome setup

## What this is

Check the saved answers returned by the welcome survey.
[Survey](../survey/README.md) defines the fields a member can restore. Check the private
persona before the member can approve it. Recognise the saved question and
whether a reply reached the server. Check the commands to start, answer
or archive a welcome. Check new survey answers, restarts, persona changes
and approvals before the handler reads the member’s history.
A person can leave setup and return later. The website needs to recognise
which answer belongs to each step before it fills in the form.

## Where it fits

This package belongs to [Protocol for assistants](../README.md).
[Web](../../../../apps/web/state/onboarding/README.md) reads progress and
saved answers directly. The [main Protocol package](../../main/src/index.ts)
also supplies review and welcome checks. All these checks use Zod to read
the fields in memory without a separate service or database connection.

[Server](../../../../apps/server/src/onboarding/routes.ts) checks access and
returns progress. [Personal onboarding](../../../agents/personal/onboarding/README.md)
works out which answers still apply from the member’s saved events in NATS JetStream.
Web can rebuild the form from that reply after a reload. The same package
checks the command fields in Server using the chat ID rules in
[Conversation events](../../../events/conversations/main/README.md).

```mermaid
flowchart LR
  web["apps/web<br/>welcome screens"] -->|asks for progress| server["apps/server<br/>onboarding route"]
  web -.-> main["protocol/main<br/>public message checks"]
  web -.-> answers
  main -.-> answers["protocol/agents/onboarding<br/>welcome checks"]
  server -.-> onboarding["Personal onboarding"]
  onboarding -.->|checks commands| answers
  answers -.->|checks identifiers| events["Events"]
  answers -.-> survey["Survey<br/>answer fields"]
  answers -.-> zod["Zod<br/>field checks"]
```

## What it is responsible for

- Recognise the next setup page after sign-in or an accepted invitation.
- Check progress, including the next step and when each answer was saved.
- Check that each answer matches its step and that saved steps are in order.
- Give persona review and welcome only the step numbers. Keep private answers in the survey.
- Recognise the name, pronouns, work description and group IDs.
- Check writing preferences and task choices against the options the form understands.
- Distinguish a deliberately omitted answer from a missing field.
- Describe the command fields for saving a step or skipping the survey.
- Recognise an uncertain save reply. The website checks name suggestions with
  [Protocol’s session checks](../../identity/sessions/README.robot.md).
- Check that a persona belongs to the current revision and survey.
- Distinguish confirmation of an edit, an approval or a request to restart.
- Recognise a saved question or a completed welcome and check an archive choice.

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

**A person reviews a persona.** Web checks that the revision number and ID
agree with the list returned by Server. If another device has changed the
survey, the old version cannot pass the check for the current generation.

**A person returns to a welcome chat.** Web can show a saved question without
starting another welcome. If the saved question has no survey generation,
Web checks progress before it lets the person send an answer.

## How to run or test it

Run these commands from the repository root. The [survey tests](test/survey.test.ts),
[review tests](../../main/test/persona.test.ts) and [chat tests](../../main/test/welcome.test.ts)
use the same public exports as the website.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-agents-onboarding
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/main/test/{onboarding-entry,persona,welcome}.test.ts
```

Read the [next setup page](src/progress.ts) after the member signs in.

```ts
import { onboardingEntrySchema } from '@opencrane/protocol-agents-onboarding/progress';

const page = onboardingEntrySchema.parse({ next: 'survey' });
```

## Where to read more

- [Answer formats](README.robot.md) lists the fields the browser checks.
- [Implementation](src/README.md) links the checks to their public names.
- [The domain map](../../../../docs/architecture/areas.md) explains who owns assistant setup.
- [Why JetStream holds the event log](../../../../docs/adr/0001-event-store-nats-jetstream.md)
  explains how the server can read saved answers again.
