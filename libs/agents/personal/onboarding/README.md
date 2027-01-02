# Personal onboarding

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Agents](../../README.md) › [Personal agents](../README.md) › Personal onboarding

**Joining an organisation** · [From an invitation to a first personal chat](../../../../docs/product/workspace-journey-review.md#the-journeys)

Accept an invitation and sign in → **Set up your assistant and answer the welcome question** → Send your first message

New members need a way to tell their personal assistant how to help them, and they may not
finish in one sitting. This part guides them through a survey and a short welcome chat.
Members with an assigned assistant also approve its instructions before the welcome. Someone
who closes the page can return to their last saved step.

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

Server asks for the member's next page at sign-in and saves their answers, while Ops
confirms the saved welcome answer independently.

```mermaid
flowchart TB
  web["Web<br/>Member setup"] -->|Send answers| server["Server<br/>Member requests"]
  server -.->|Uses| welcome["Onboarding<br/>Survey and welcome"]
  ops["Ops<br/>Background jobs"] -.->|Uses| confirm["Onboarding<br/>Welcome confirmation"]
  welcome -->|Read progress and save answers| events["NATS JetStream<br/>Event log"]
  confirm -->|Check answer and record completion| events
  confirm -.->|Check membership| people["People<br/>Member and assistant"]
```

### Business logic

**Which page opens after sign-in?**

[Onboarding checks these rules in order](welcome/src/entry.ts). The first match decides.

```mermaid
flowchart TD
  done("Setup skipped or<br/>welcome complete?") -->|Yes| workspace["Open workspace"]
  done -->|No| begun("Welcome started?")
  begun -->|Yes| resume["Resume welcome"]
  begun -->|No| survey("Survey complete?")
  survey -->|No| fill["Open survey"]
  survey -->|Yes| approved("Instructions approved?")
  approved -->|No| review["Review instructions"]
  approved -->|Yes| start["Start welcome"]
```

Skipping setup or completing welcome takes the member to the workspace. Otherwise
they resume an existing welcome, finish the survey or review the instructions.
Approval leads to the welcome question. Someone without an assistant can continue
from the review page without approving instructions.

- A member can skip setup to reach the workspace, but skipping does not open personal chat.
- Access and budget checks still apply separately after the welcome is complete.
- Survey answers are saved separately from the welcome answer.
- The welcome question depends on whether the member had a personal assistant when the
  welcome began.
- Members can revise their instructions, and only an approved version is used in chat.
- Finishing requires neither a running computer nor a model call.

<details>
<summary>Technical details</summary>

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

</details>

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
