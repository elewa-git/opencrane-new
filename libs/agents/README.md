# Agents

## What this is

Define who an assistant belongs to and how it is set up.
A personal assistant belongs to one member. A shared assistant belongs to a group.
An administrator chooses which models and tools a shared assistant may use.
The assistant keeps its identity when its computer goes to sleep.

## Where it fits

[Agents](../../docs/architecture/areas.md#agents) is a business domain. Its code
runs inside [Server](../../apps/server/README.md), [Ops](../../apps/ops/README.md)
and [Agent Gateway](../../apps/agent-gateway/README.md).
Server handles the signed-in request. Ops reacts to saved events and resumes
unfinished work after a restart. Both use [Event Store](../event-store/README.md)
to read the silo’s log in NATS JetStream.

[People](../people/README.md) checks membership and supplies the personal
assistant ID. [Computers](../computers/README.md)
claims and starts an assistant’s runtime. [Models](../models/README.md) checks
individual calls and spending. Creating an assistant does not call a model.

| Package | When to use it |
| --- | --- |
| [Onboarding](personal/onboarding/main/README.md) | Save a change once and confirm its receipt. |
| [Survey](personal/onboarding/survey/README.md) | Save an answer, revision or approval. |
| [Persona](personal/onboarding/persona/README.md) | Build drafts or read approved instructions. |
| [Welcome](personal/onboarding/welcome/README.md) | Choose a question and check personal chat access. |
| [Completion](personal/onboarding/completion/README.md) | Confirm saved answers and recover jobs. |
| [Catalogue agent](catalogue/README.md) | Ask Gateway for a complete list of tools before review. |
| [Personal verification](personal/verification/README.md) | Ask the reviewed tool which account a member has connected. |
| [Shared assistants](shared/README.md) | Check a group’s choices and create its assistant. |
| [Provider verification agent](verification/README.md) | Send the fixed model test after an administrator consents and Budget reserves the cost. |

```mermaid
flowchart LR
  server["Server"] -.->|checks answers| welcome["Personal onboarding"]
  ops["Ops"] -.->|recovers unfinished welcomes| welcome
  server -.->|creates an assistant| shared["Shared assistants"]
  agents["Catalogue and verification agents"] -->|fixed requests| gateway["Agent Gateway"]
  welcome -.->|checks membership and assistant ID| people["People"]
  shared -.->|checks access| people
  welcome -.->|confirms answers| store["Event Store"]
  shared -.->|records creation| store
```

## What it is responsible for

- Request a server description and each page of tools through Gateway.
- Ask the reviewed identity tool for a member’s account through Gateway.
- Check which assistants a member can see and use.
- Record the group, payer and access choices for a new shared assistant.
- Record survey answers and the version of a persona a member approves.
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
nice -n 10 npm run typecheck -w @opencrane/agents-personal-onboarding-welcome -w @opencrane/agents-shared
nice -n 10 npx vitest run apps/server/test/survey/survey-http.test.ts apps/ops/test/onboarding/welcome-recovery.test.ts
```

Read the question for a welcome that began with a personal assistant.

```ts
import { welcomeScripts } from '@opencrane/agents-personal-onboarding-welcome/script';

const question = welcomeScripts['welcome-v1'].assistant.question;
```

## Where to read more

- [Personal assistants](personal/README.md) explains the role of a member's assignment.
- [Route contracts](../../apps/server/src/onboarding/README.robot.md) describe saved answers.
- [Shared commands](shared/README.robot.md) explain who may create a group assistant.
