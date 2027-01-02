# Initial Memory for a private turn

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Initial Memory for a private turn

**Starting a private assistant turn**

Member starts a private turn → **Select and check starting facts** → Hand facts to the assistant once

## What this is

An assistant can answer better when it starts with the member's preferences and pinned
facts. This package chooses the facts it may see, checks access again and hands over the
text once. A member can also preview the facts that fit.

## Where it fits

[Server](../../../apps/server/src/chat/credentials/README.md) supplies the
member and active turn. This part of [Memory](../README.md) checks current
rights and asks [History](../history/README.md) which facts are available.
[Isolation](../../isolation/README.md) checks the private keys for this installation.
Server keeps the connection to the Computer.

```mermaid
flowchart LR
  server["apps/server<br/>private turn"] -.-> initial["libs/memory/initial-delivery<br/>first input"]
  initial -.-> grants["libs/authz<br/>permissions"]
  initial -.-> models["libs/models<br/>turn and policy"]
  initial -.-> history["libs/memory/history<br/>saved revisions"]
  initial -.-> isolation["libs/isolation<br/>private keys"]
  initial -.-> store["libs/event-store<br/>delivery records"]
  initial -->|reads selected facts| database["PostgreSQL<br/>Memory read tables"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Has this input already been sent?"} -->|Yes| yesPath["Do not send it again"]
  decision -->|No| noPath["Recheck access and facts"]
```

- An expired fact or lost permission can still stop delivery after the selection is
  prepared.

## What it is responsible for

- Confirm membership, the active turn, the original Computer and current access.
- Select permitted preferences and pinned facts within the input limit.
- Record which revisions were prepared and loaded without saving a second copy of their text.
- Recheck access and the selected revisions before handing over the text once.

## Processes it handles

1. **A member previews a turn.** Server asks for the facts that fit in the
   first input. The reader checks the original session, the current grants
   and the sources that support each fact.
2. **A personal assistant receives input.** Server prepares the selection and
   records the load. An expired fact or a lost grant can still prevent
   release. The input cannot be sent twice, even if the first reply was lost.

## How to run or test it

Start the [Server test services](../../../apps/server/README.robot.md#test-dependencies).
From the repository root, run the package and delivery checks.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-initial-delivery
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery/initial
```

Server can ask for a preview without sending it to the Computer.

```ts
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { turnMemoryPreview } from '@opencrane/memory-initial-delivery/preview';

function preview(options: MemoryOptions, memberId: string, conversationId: string, turnId: string)
{
  const turn = { conversationId, turnId };
  return turnMemoryPreview(options, memberId, turn);
}
```

## Where to read more

- [Source guide](src/README.md) covers the preview and release checks.
- [Implementation guide](README.robot.md) lists deadlines, size limits and saved events.
- [Recall](../recall/README.md) checks pages requested after the turn starts.
