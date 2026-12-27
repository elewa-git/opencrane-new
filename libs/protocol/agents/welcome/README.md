# Welcome chat messages

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about assistants](../README.md) › Welcome chat messages

**Completing the welcome chat**

Open the welcome question → **Save the answer** → Confirm completion

## What this is

A member may close the browser before their welcome answer is fully processed. These
messages let Web tell whether to ask the question, wait or open the workspace.

## Where it fits

These [assistant messages](../README.md) run in memory. The
[Web chat store](../../../../apps/web/state/onboarding/chat/README.md)
reads the saved question. [Personal onboarding](../../../agents/personal/onboarding/welcome/README.md)
checks requests against the member’s history in the event log and records
accepted changes. A worker can finish the welcome after Web has closed.
[Onboarding](../onboarding/README.md) names the saved welcome states.
[Progress](../progress/README.md) checks the step numbers without keeping private answers.

```mermaid
flowchart LR
  web["Web<br/>welcome chat"] -.-> replies["Welcome<br/>saved question and receipts"]
  agents["Personal onboarding"] -.-> request["Welcome<br/>start and answer"]
  agents -.-> replies
  replies -.-> request
  replies -.-> survey["Survey<br/>save confirmation"]
  replies -.-> progress["Progress<br/>saved step numbers"]
  request -.-> ids["Conversations<br/>identifier rules"]
  replies -.-> ids
  agents -.->|identify a blocked start| required["Welcome refusal"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the saved answer confirmed as complete?"} -->|Yes| yesPath["Enter the workspace"]
  decision -->|No| noPath["Wait and check the original command again"]
```

- Saving an answer does not by itself complete the welcome.
- Ops can confirm a saved answer later, even after the browser has closed.
- While an answer is waiting, Web can check the original command again without sending the
  answer twice.
- If the question has no saved answer, the member can still reply.
- A blocked start returns a refusal that sends the member back to their unfinished welcome.
- A receipt must name the expected operation before Web compares the command ID.
- A survey summary does not reveal the member's private answers.

<details>
<summary>Technical details</summary>

Check the saved welcome question and the result of a reply or archive choice.
A member who leaves the page while an answer is being saved needs to know
whether to continue or wait. The saved welcome also identifies which script
the member saw.

</details>

## What it is responsible for

- Name the [refusal](src/commands.types.ts) that returns a member to an unfinished welcome.
- Check requests to open a welcome, answer its question or archive it.
- Distinguish an unanswered question from an answer still waiting for completion.
- Read a survey summary without exposing the member’s private answers.
- Check the operation on a receipt before Web compares the command ID.

## Processes it handles

A member sends an answer and closes the browser. On return, the saved
answer is visible but completion is still pending. Web can check the
original command again without resubmitting the answer. Once the worker
confirms completion, the member can enter the workspace.

## How to run or test it

Read a decoded reply before deciding whether to offer the question again.

```ts
import { savedWelcomeSchema } from '@opencrane/protocol-agents-welcome';

const welcome = savedWelcomeSchema.parse(reply);
```

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-agents-welcome
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/welcome/test
```

## Where to read more

See [the fields](README.robot.md), [source guide](src/README.md),
[examples](test/README.md) and [the worker](../../../agents/personal/onboarding/README.md).
