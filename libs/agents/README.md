# Agents

## What this is

Provide the welcome questions and confirm saved answers for new members.
The question depends on whether a personal assistant was assigned when
welcome began. A worker checks the saved answer before recording completion.
No computer or model call is needed.

## Where it fits

[Server](../../apps/server/README.md) uses the questions when it shows a welcome
and checks an answer. [Ops](../../apps/ops/README.md) registers the worker
and asks this shared library to recover unfinished work on restart.

```mermaid
flowchart LR
  server["apps/server<br/>welcome routes"] -.->|reads saved script choices| agents["libs/agents<br/>personal assistant welcome"]
  ops["apps/ops<br/>background workers"] -.->|confirms and recovers answers| agents
  agents -.-> access["libs/models, libs/people and libs/authz<br/>membership and access checks"]
  agents -.-> events["libs/events<br/>saved record formats"]
  agents -.->|reads and saves events| store["libs/event-store<br/>event log"]
  agents -.->|reads saved changes| reads["libs/projections<br/>event readers"]
  agents -.->|queues missing work| handlers["libs/handlers<br/>background jobs"]
```

## What it is responsible for

- Keep the questions and step names for each version of the welcome script.
- Match a saved answer to the member, script and assignment recorded at the start.
- Recheck access and save completion once, even when the answer is delivered twice.
- Restore missing jobs and retry failed jobs in their original order.

## Processes it handles

1. **A member answers a question.** The server saves the answer and shows it
   as pending. The worker checks it against the saved welcome, checks membership
   and records completion.
2. **A member gets an assistant later.** A welcome begun without an assistant
   keeps its original question. The new assignment cannot change that answer.
3. **A worker restarts.** Agents checks which saved answers still need work.
   It restores missing jobs and retries failed ones before normal work starts.

## How to run or test it

Run from the repository root. The tests need local NATS, Docker and PostgreSQL.

```sh
nice -n 10 npm run typecheck -w libs/agents
nice -n 10 npx vitest run apps/server/test/survey-http.test.ts apps/ops/test/welcome-recovery.test.ts
```

Read the question for a welcome that began with a personal assistant.

```ts
import { welcomeScripts } from '@opencrane/agents';

const question = welcomeScripts['welcome-v1'].assistant.question;
```

## Where to read more

- [Welcome](src/personal/onboarding/welcome/README.md) connects the script to the worker.
- [Route contracts](../../apps/server/src/onboarding/README.robot.md) describe the saved answers.
- [Worker rules](README.robot.md) cover retries, time limits and access checks.
