# Welcome questions and personal chat

## What this is

Select the next page, record a welcome answer and check access to personal chat.

## Where it fits

[Server](../../../../../apps/server/src/onboarding/README.md) checks the session and sends
commands here. [Protocol](../../../../protocol/agents/welcome/README.md) checks their shape.
The [completion worker](../completion/README.md) confirms the saved answer separately.

```mermaid
flowchart LR
  server["Server"] -.->|check a welcome| welcome["Welcome"]
  welcome -.->|identify an unfinished welcome| refusal["Protocol · welcome refusal"]
  welcome -.->|resume last step| history["Onboarding history"]
  welcome -.->|save an answer| append["Onboarding write"]
  append -.->|append once| events["Event store"]
  append -.->|confirm the receipt| history
  worker["Completion worker"] -.->|confirm the answer| events
```

## What it is responsible for

Choose the question, check the answer and its receipt, and record archive choices. The package
runs inside Server. No Computer or model call is needed.

## Processes it handles

When a member gets a personal assistant partway through a welcome, the original question still
applies. A saved answer stays pending until the worker confirms the matching start, generation
and step.

## How to run or test it

Run from the repository root. The integration tests need NATS and a disposable PostgreSQL database.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents-personal-onboarding-welcome
nice -n 10 npx vitest run apps/server/test/identity/welcome/welcome-ordering.test.ts
```

```ts
import { welcomeScripts } from '@opencrane/agents-personal-onboarding-welcome/script';

const question = welcomeScripts['welcome-v1'].no_assistant.question;
```

## Where to read more

- [Personal onboarding](../README.md) shows the member journey and the other packages.
- [Source guide](src/README.md) identifies the code to change.
- [Implementation details](README.robot.md) describe the checks and their limits.
