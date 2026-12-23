# Agents

## What this is

Define who an assistant belongs to and how it is set up.
A personal assistant belongs to one member. A shared assistant belongs to a group.
An administrator chooses which models and tools a shared assistant may use.
The assistant keeps its identity when its computer goes to sleep.

## Where it fits

[Agents](../../docs/architecture/areas.md#agents) is a business domain. Its code
runs inside [Server](../../apps/server/README.md) and [Ops](../../apps/ops/README.md).
Server handles the signed-in request. Ops reacts to saved events and resumes
unfinished work after a restart. Both use [Event Store](../event-store/README.md)
to read the silo’s log in NATS JetStream.

[People](../people/README.md) checks membership. [Computers](../computers/README.md)
claims and starts an assistant’s runtime. [Models](../models/README.md) checks
individual calls and spending. Creating an assistant does not call a model.

```mermaid
flowchart LR
  server["apps/server<br/>assistant routes"] -.->|checks setup requests| agents["libs/agents<br/>personal and shared assistants"]
  ops["apps/ops<br/>background workers"] -.->|confirms and recovers answers| agents
  agents -.-> access["libs/models, libs/people and libs/authz<br/>membership and access checks"]
  agents -.-> events["libs/events<br/>saved record formats"]
  agents -.->|reads and saves events| store["libs/event-store<br/>event log"]
  agents -.->|reads saved changes| reads["libs/projections<br/>event readers"]
  agents -.->|queues missing work| handlers["libs/handlers<br/>background jobs"]
```

## What it is responsible for

- Record the group, payer and access choices for a new shared assistant.
- Keep a member’s first conversation consistent with their original welcome.
- Resume pending onboarding work after a worker restarts.

## Processes it handles

1. **An admin creates a shared assistant.** Server checks the request and Agents
   records the creation once. Ops can then claim a computer. Retrying with
   different settings under the same command identifier returns a conflict.
2. **A member returns during setup.** The saved welcome determines the question.
   After a restart, Ops checks the answer and membership before recording completion.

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

- [Personal onboarding](src/personal/onboarding/README.md) explains what happens after an answer.
- [Shared assistants](src/shared/README.md) explains the choices an administrator can make.
- [Route contracts](../../apps/server/src/onboarding/README.robot.md) describe the saved answers.
- [Worker rules](README.robot.md) cover retries, time limits and access checks.
