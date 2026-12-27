# Computer turn records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Computer events](../README.md) › Computer turn records

**Recording Computer turns**

Server records the turn → **Check task, provider and outcome** → See whether work is running

## What this is

The Computer lifecycle needs turn records to decide whether work is still running. Server
records each turn before work begins, and a later event reports the outcome. These checks
cover ordinary chat turns and tasks delegated by a parent turn. They read saved details in
memory and never start work or contact a provider.

## Where it fits

These [Computer events](../README.md) are part of the
[registered history](../../main/src/bridge-events.ts). The
[Computer lifecycle](../../../computers/lifecycle/README.md) uses turn records
when deciding whether work is still running.

```mermaid
flowchart LR
  registry["Event registry"] -.-> turns["Computer turn records"]
  lifecycle["Computer lifecycle"] -.-> turns
  turns -.-> task["Delegation checks"]
  turns -.-> provider["Saved provider choice"]
  turns -.-> fields["Conversation turn fields"]
```

### Business logic

- Older chat turns without a recorded provider choice remain readable.
- The final status must suit the kind of task that ran.

## What it is responsible for

- Distinguish a chat task from delegated work.
- Check that a recorded provider and model belong together.
- Check the final status against the kind of task that ran.

## Processes it handles

Server records a turn before work begins. A later event reports its outcome.
These checks run in memory when a caller reads the record. They start no
process and never contact a provider.

## How to run or test it

Read a chat turn that predates recorded provider choices.

```ts
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';

const start = {
  assistantId: 'asst_1', computerId: 'computer_1', conversationId: 'conv_1',
  turnId: 'turn_1', threadId: 'thread_1', requesterId: 'mem_1', task: 'chat_turn',
};
const turn = computerTurnStartedDataSchema.parse(start);
```

Run the checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-computers-turns
nice -n 10 npx vitest run --maxWorkers=1 tests/events/computers/test/delegation.test.ts
nice -n 10 npx vitest run --maxWorkers=1 tests/events/budgets/test/provider-turn-validation.test.ts
```

## Where to read more

- [Turn contracts](README.robot.md) explains the task and status fields.
- [Source guide](src/README.md) links the checks and their dependencies.
- [Provider choices](../../models/providers/README.md) describes the saved selection.
