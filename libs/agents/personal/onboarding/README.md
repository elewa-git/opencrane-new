# Personal onboarding

## What this is

Guide a member through the survey, persona review and welcome conversation.
Each person can resume from the last saved step. They can revise their
personal assistant’s instructions and approve one version for use in chat.
The question depends on whether the member had a personal assistant when
welcome began. A worker can finish the check after the member leaves the page.
The member needs neither a running computer nor a model call to finish.

## Where it fits

This part of [Agents](../../README.md) runs in two processes. The
[Server routes](../../../../apps/server/src/onboarding/README.md) save the
answer through this package in NATS JetStream. [Ops](../../../../apps/ops/README.md) runs the
completion handler. It asks [People](../../../people/README.md) for the
expected assistant ID and checks membership and the saved assignment before
recording completion. The job queue and delivery receipts live in PostgreSQL.
Web and Server use [Protocol](../../../protocol/agents/README.md)
to check what the member sent. This package checks the request against the
member’s saved progress before recording a change.

```mermaid
flowchart LR
  server["Server"] -.->|reads questions and checks completion| welcome["Personal onboarding"]
  ops["Ops"] -.->|confirms answers and recovers jobs| welcome
  welcome -.->|checks welcome commands| protocol["Protocol"]
  welcome -.->|checks membership and assistant ID| people["People"]
  welcome -.->|checks access| conversations["Conversations"]
  welcome -.->|reads answers and records completion| store["Event Store"]
  welcome -.->|restores pending work| handlers["Handlers"]
```

## What it is responsible for

- Stop a personal chat before it saves a message if the member has yet to finish welcome.
- Recover the member’s next step after sign-in, a restart or a lost reply.
- Protect saved answers and revisions with the member’s personal keys.
- Supply the approved persona only for an eligible personal assistant turn.
- Keep each version of the welcome questions with its step identifiers.
- Check that the answer belongs to the current welcome and the correct member.
- Find saved answers that still need work when Ops restarts.

## Processes it handles

**A member edits the survey.** An earlier edit clears later answers from
current progress. Restarting keeps the encrypted history. A later edit or
restart leaves the previously approved persona in effect.

**A member answers.** Server uses the saved version and assignment to choose the
question. The worker checks the answer before recording completion. An answer
from an earlier welcome cannot finish a new one.

**Ops restarts.** Recovery compares saved answers with jobs and receipts.
It queues missing work. If membership has ended, the answer stays pending.

## How to run or test it

Run from the repository root with NATS, PostgreSQL and Docker available.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents-personal-onboarding
nice -n 10 npx vitest run apps/server/test/survey/survey-http.test.ts apps/ops/test/onboarding/welcome-recovery.test.ts
```

```ts
import { welcomeScripts } from '@opencrane/agents-personal-onboarding/welcome/script';

const question = welcomeScripts['welcome-v1'].no_assistant.question;
```

## Where to read more

- [Survey](src/survey/README.md) covers step order, saved results and restarts.
- [Persona](src/persona/README.md) explains approval and use in a chat.
- [Welcome code](src/welcome/README.md) shows where each check runs.
- [Worker rules](README.robot.md) cover time limits, retries and recovery.
- [Server contracts](../../../../apps/server/src/onboarding/README.robot.md) describe the saved answers.
