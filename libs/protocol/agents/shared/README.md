# Shared assistant messages

## What this is

Check the assistants a member can choose and the changes an administrator can follow.
A team can share an assistant without sharing the member’s conversation.
The person starting a session needs to see which group pays. The administrator
also needs the models and tools granted to the assistant.

## Where it fits

These [assistant messages](../README.md) are used in the
[People store](../../../../apps/web/state/people/shared-assistants/README.md) and
[session picker](../../../../apps/web/state/conversations/shared/README.md).
The [shared assistant commands](../../../agents/shared/README.md) check who may
act. This package checks replies in memory without calling Server or a model.

```mermaid
flowchart LR
  admin["People<br/>assistant setup"] -.-> checks["Shared assistant messages"]
  sessions["Conversations<br/>session choices"] -.-> checks
  checks -.-> assistants["Assistant records<br/>name limits, kinds and grants"]
  checks -.-> progress["Record receipts<br/>saved status and progress"]
  checks -.-> computers["Computer inventory<br/>status"]
  checks -.-> json["JSON<br/>extra fields"]
```

## What it is responsible for

- Give the creation form the name limits used when saving an assistant.
- Check the names, models, grants and current status on an administrator’s list.
- Keep grants and extra administration details out of a member’s session choices.
- Distinguish a saved command from one already visible in lists and permissions.

## Processes it handles

An administrator submits a new assistant with an owning group and a paying
group. The initial receipt identifies the saved change. Web can ask for it
again using the same command ID. The status reply reports progress in the
directory and permissions separately. Once the assistant is available, a
member can select it for a private conversation.

## How to run or test it

Pass the decoded list to the check for the screen that will use it.

```ts
import { sessionAssistantListSchema } from '@opencrane/protocol-agents-shared';

const list = sessionAssistantListSchema.parse(reply);
```

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-agents-shared
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/shared/test
```

## Where to read more

See the [response fields](README.robot.md), [source guide](src/README.md),
[examples](test/README.md) and [Computer status checks](../../computers/inventory/README.md).
