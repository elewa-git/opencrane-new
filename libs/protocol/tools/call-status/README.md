# Status of an approved tool call

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Tool messages](../README.md) › Status of an approved tool call

**Recovering from a lost reply**

Connection fails mid-call → **Check saved attempts** → Decide on a retry

## What this is

When a connection drops, a member needs to know whether the request may already have reached
the tool. A missing reply cannot show that trying again is safe. This package checks the
saved attempts and retry decision for the original call.

## Where it fits

The approval reader uses this format for what a participant may see, Server checks that
person's current access, and the computer connection uses the message names while a call
waits.

This [Tools](../README.md) contract describes what the
[approval reader](../../../tools/approvals/src/original-call-status.ts)
can return to a participant. [Server](../../../../apps/server/src/chat/approvals/approvals.ts)
checks the participant's current access. The [computer connection](../../../../apps/server/src/chat/approvals/bridge-approvals.ts)
checks which approval is waiting before asking Tools to read its history.
[Message names](src/frames.ts) distinguish a pending approval from a decision
and a request to check the original call.
[Tool calls](../../../events/tools/calls/README.md) defines the saved outcomes and evidence.
The contract runs in memory, with
no direct connection to an agent, tool or event store.

```mermaid
flowchart LR
  server["apps/server<br/>chat requests"] -.-> reader["Tools Approvals<br/>saved attempts"]
  reader -.-> status["Protocol Tools<br/>call status"]
  computer["apps/computer<br/>tool waits"] -.->|approval message names| status
  server -.->|reads approval messages and retry results| status
  status -.-> zod["Zod<br/>field checks"]
  status -.-> dispatch["Events<br/>dispatch outcomes and evidence"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the outcome established?"} -->|Yes| yesPath["Show the recorded outcome"]
  decision -->|No| noPath["Show any permit use"]
```

- The original request, approval, requester and turn stay together, with the dates and
  evidence recorded for each attempt.
- Arguments, results and credentials are left out of the status.
- A used permit does not prove that the request reached the tool.
- A retry needs a separate decision, and recognising that decision grants no permission to
  call a tool.

## What it is responsible for

- Name the receipts exchanged while a Computer holds the original tool call.
- Keep the original request, approval, requester and turn together.
- Preserve the dates and evidence recorded for each attempt.
- Exclude arguments, results and credentials from the status.
- Recognise the retry decision without granting permission to call a tool.

## Processes it handles

A participant opens a call after losing the reply. The reader looks for
each saved attempt. If the outcome cannot be established, the status can
still show when the permit was used. A retry needs a separate decision.

## How to run or test it

Run these commands from the repository root. No service needs to be running.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-tools-call-status
nice -n 10 npx vitest run libs/protocol/tools/call-status/test
```

For example, a response containing just a retry decision is incomplete.

```ts
import { originalCallStatusSchema } from '@opencrane/protocol-tools-call-status';

const result = originalCallStatusSchema.safeParse({ retry: 'ended' });
// result.success is false because the original request is missing.
```

## Where to read more

- [Participant fields](README.robot.md) explain which dates may be absent.
- [Approval API](../../../../docs/api/approvals.md) describes access and retry rules.
- [Source](src/README.md) and [tests](test/README.md) show how replies are checked.
