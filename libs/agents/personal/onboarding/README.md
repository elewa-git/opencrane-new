# Personal onboarding

## What this is

Choose a welcome question and confirm the member’s saved answer.
The question depends on whether the member had a personal assistant when
welcome began. A worker can finish the check after the member leaves the page.
The member needs neither a running computer nor a model call to finish.

## Where it fits

This part of [Agents](../../README.md) runs in two processes. The
[Server routes](../../../../apps/server/src/onboarding/README.md) save the
answer in NATS JetStream. [Ops](../../../../apps/ops/README.md) runs the
completion handler. It checks membership and the saved assignment before
recording completion. The job queue and delivery receipts live in PostgreSQL.

```mermaid
flowchart LR
  server["Server"] -.->|reads questions| welcome["Personal onboarding"]
  ops["Ops"] -.->|confirms answers and recovers jobs| welcome
  welcome -.->|checks membership| people["People"]
  welcome -.->|checks assistant identity| models["Models"]
  welcome -.->|reads answers and records completion| store["Event Store"]
  welcome -.->|restores pending work| handlers["Handlers"]
```

## What it is responsible for

- Keep each version of the welcome questions with its step identifiers.
- Check that the answer belongs to the current welcome and the correct member.
- Find saved answers that still need work when Ops restarts.

## Processes it handles

**A member answers.** Server uses the saved version and assignment to choose the
question. The worker checks the answer before recording completion. An answer
from an earlier welcome cannot finish a new one.

**Ops restarts.** Recovery compares saved answers with jobs and receipts.
It queues missing work. If membership has ended, the answer stays pending.

## How to run or test it

Run from the repository root with NATS, PostgreSQL and Docker available.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents-personal-onboarding
nice -n 10 npx vitest run apps/server/test/survey-http.test.ts apps/ops/test/welcome-recovery.test.ts
```

```ts
import { welcomeScripts } from '@opencrane/agents-personal-onboarding';

const question = welcomeScripts['welcome-v1'].no_assistant.question;
```

## Where to read more

- [Welcome code](src/welcome/README.md) shows where each check runs.
- [Worker rules](README.robot.md) cover time limits, retries and recovery.
- [Server contracts](../../../../apps/server/src/onboarding/README.robot.md) describe the saved answers.
