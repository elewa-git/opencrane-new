# Personal onboarding

Guide a member through the survey, persona review and welcome conversation.
Each person can resume from the last saved step. They can revise their
personal assistant’s instructions and approve one version for use in chat.
The question depends on whether the member had a personal assistant when
welcome began. A worker can finish the check after the member leaves the page.
The member needs neither a running computer nor a model call to finish.

## What it is responsible for

- Stop a personal chat before it saves a message if the member has yet to finish welcome.
- Recover the member’s next step after sign-in, a restart or a lost reply.
- Protect saved answers and revisions with the member’s personal keys.
- Supply the approved persona only for an eligible personal assistant turn.
- Keep each version of the welcome questions with its step identifiers.
- Check that the answer belongs to the current welcome and the correct member.
- Find saved answers that still need work when Ops restarts.

## Main files

- [Progress and writes](main/README.md) saves one change and checks the original receipt.
- [Survey](survey/README.md) records answers, revisions and approvals.
- [Persona](persona/README.md) prepares drafts and checks approved instructions.
- [Welcome](welcome/README.md) checks answers, archive choices and access to personal chat.
- [Completion](completion/README.md) confirms answers and restores unfinished jobs.

## How it connects

This part of [Agents](../../README.md) runs in two processes. The
[Server routes](../../../../apps/server/src/onboarding/README.md) save the
answer through the welcome package in NATS JetStream. [Ops](../../../../apps/ops/README.md) runs the
completion handler. It asks [People](../../../people/README.md) for the
expected assistant ID and checks membership and the saved assignment before
recording completion. The job queue and delivery receipts live in PostgreSQL.
Web and Server use [Protocol](../../../protocol/agents/README.md)
to check what the member sent. The handler checks the request against the
member’s saved progress before recording a change.

```mermaid
flowchart LR
  server["Server"] -.->|check the next question| welcome["Welcome"]
  server -.->|save an answer or approval| survey["Survey"]
  survey -.->|render the draft| persona["Persona"]
  survey -.->|check generation| history["Onboarding history"]
  welcome -.->|find the original question| history
  persona -.->|read a revision| history
  ops["Ops"] -.->|confirm answers and recover jobs| worker["Completion"]
  worker -.->|verify the saved answer| events["Event store"]
  survey -.->|save a change| append["Onboarding write"]
  welcome -.->|save a change| append
  append -.->|confirm the saved command| history
  append -.->|append once| events
  history -.->|read the personal stream| events
```

## How to run or test it

Run from the repository root with NATS, PostgreSQL and Docker available.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents-personal-onboarding-welcome
nice -n 10 npx vitest run apps/server/test/survey/survey-http.test.ts apps/ops/test/onboarding/welcome-recovery.test.ts
```

```ts
import { welcomeScripts } from '@opencrane/agents-personal-onboarding-welcome/script';

const question = welcomeScripts['welcome-v1'].no_assistant.question;
```

See the [worker and retry rules](README.robot.md) for time limits and recovery.
