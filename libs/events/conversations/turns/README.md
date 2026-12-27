# Assistant turns

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Conversation events](../README.md) › Assistant turns

**Recording assistant turns**

Post authored message → **Validate turn records** → Track stops and outcomes

## What this is

Each attempt by an assistant to answer a message forms one turn, while standalone posts need
no assistant reply. This package checks post, reply, reasoning summary, stop and outcome
records in memory so readers know which replies belong together and why work stopped. It
opens no connections and never starts or stops a Computer.

## Where it fits

Within [Conversation events](../README.md), these checks run in memory.
The [registry](../../main/src/registry.ts) checks the records saved in
the conversation. [Server](../../../../apps/server/src/chat/turns/bridge-poll.ts)
and [Conversations](../../../conversations/main/src/turns/messages/bridge-input.ts)
read stop requests. [Computers](../../../computers/lifecycle/src/computer-activity.ts)
reads the outcome to track current work.

```mermaid
flowchart LR
  registry["Event registry"] -.-> checks["Turn checks"]
  readers["Server and Conversations"] -.-> checks
  computers["Computer activity"] -.-> checks
  checks -.-> prose["Conversation text"]
  checks -.-> fields["Shared fields"]
  checks -.-> envelope["Event author kinds"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the message linked to the start of an assistant turn?"} -->|Yes| yesPath["Follow that turn's replies and outcome"]
  decision -->|No| noPath["Treat it as a standalone message"]
```

- The start of a turn identifies the assistant, and its replies and final outcome refer to
  the same turn.
- A member's request to stop stays distinct from a budget stop.

## What it is responsible for

- Share the [execution choices and message formats](src/fields.ts) used by readers.
- Identify the conversation and turn that each report describes.
- Check the [kind of author](../../envelope/README.md), text and any attachments
  on a [posted message](src/messages.ts).
- Check the text saved with an assistant reply or reasoning summary.
- Keep a member’s request to stop distinct from a budget stop.

## Processes it handles

A post names its author and conversation. When an assistant replies,
a start identifies the assistant. Its replies and the final outcome refer to
the same turn. A stop request names who asked or which budget stop applies.
The caller checks permission and records the outcome. This library opens no
connections and never starts or stops a Computer.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-conversations-turns
nice -n 10 npx vitest run --maxWorkers=1 libs/events/conversations/turns/test
nice -n 10 npx vitest run --maxWorkers=1 libs/events/main/test/parse.test.ts
```

Here a member asks to stop a turn.

```ts
import { agentTurnStopRequestedDataSchema } from '@opencrane/events-conversations-turns/lifecycle';

const request = { conversationId: 'chat_1', turnId: 'turn_1', requestedBy: 'member_1' };
const stop = agentTurnStopRequestedDataSchema.parse(request);
```

## Where to read more

- [Record fields](README.robot.md) describes the accepted forms of each record.
- [Examples](test/README.md) cover current and earlier turn records.
- [Source guide](src/README.md) maps the turn checks to their owners.
- [Computer reports](../reports/README.md) explains what the agent can report.
