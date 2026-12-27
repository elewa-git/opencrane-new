# Welcome questions and personal chat

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Agents](../../../README.md) › [Personal agents](../../README.md) › [Personal onboarding](../README.md) › Welcome questions and personal chat

**Joining an organisation**

Answer the welcome question → **Wait for confirmation** → Continue to other chat checks

## What this is

The welcome makes sure a member has finished setup before they use personal chat. This
package asks a suitable question, saves the answer and checks whether the welcome is
complete. As a separate job, it works out which page a member should see when they sign in.

## Where it fits

Server asks for a page name at sign-in and redirects the member there, and separately asks
for the welcome check before it saves a personal chat message.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is the welcome complete?"} -->|Yes| yesPath["Continue to access and spending checks"]
  decision -->|No| noPath["Refuse the message before saving"]
```

- A personal chat message is refused before it is saved if the welcome is not complete.
- A completed welcome only lets the request continue to the remaining access and spending
  checks, and does not open personal chat by itself.
- The question follows the assignment recorded when the welcome began, even if the member
  receives a personal assistant partway through.
- A saved answer stays pending until the background worker confirms the matching start,
  generation and step.
- The member can archive a completed welcome, and that choice is recorded.
- No computer or model call is needed for the welcome.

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
