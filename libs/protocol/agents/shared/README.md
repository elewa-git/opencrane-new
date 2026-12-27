# Shared assistant messages

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about assistants](../README.md) › Shared assistant messages

**Sharing an assistant with a team**

Administrator submits the new assistant → **Administrator follows its saved status** → Member chooses it for a private conversation

## What this is

A team can share an assistant while each member's conversation stays private. Administrators
need to see its models, tools and progress after creating it. Members need to see which
group pays before they start a session.

## Where it fits

The People screen and the session picker use these checks to read replies, while the server
commands decide who may act.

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

### Business logic

- A new assistant is submitted with an owning group and a paying group.
- A receipt shows that the change was saved, and lists and permissions may still be catching
  up.
- The website can ask for the same receipt again by reusing the original command ID.
- Progress in the directory and in permissions is reported separately, so an administrator
  can see which one is still pending.
- Administrators can see grants, while members receive only the details needed to choose an
  assistant.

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
