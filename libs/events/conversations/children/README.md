# Child conversation records

## What this is

Check requests to start a child conversation and publish a reviewed result to its parent.
A member can ask an assistant to work in a separate chat. The member chooses who
joins it, which group pays and which update to share back.

## Where it fits

This part of [Conversation events](../README.md) runs in memory.
[Server](../../../../apps/server/src/chat/children/child-routes.ts) passes the member's request to
[Conversations](../../../conversations/main/src/turns/children/README.md).
The command checks current access before saving a change.
The [event reader](../../main/src/parse.ts) and [Projections](../../../projections/conversations/children/src/child-requests.ts)
use the same rules when reading it back.

```mermaid
flowchart LR
  commands["Child conversation commands"] -.-> child["Child records"]
  registry["Event reader"] -.-> child
  projections["Projections"] -.-> child
  child -.-> conversations["Participants and identifiers"]
  child -.-> budget["Budget allowance"]
  child -.-> turns["Posted message text"]
  child -.-> events["Event envelopes and examples"]
```

## What it is responsible for

- Check the [request](src/child-request.ts) against the parent message and recorded joins.
- Check which failure a retry refers to and limit the number of attempts.
- Require [activation](src/child-activation.ts) to follow creation and the first saved input.
- Check that a [published result](src/child-publication.ts) identifies its source.

## Processes it handles

**Starting a child.** The request records the original choices. Each retry identifies
a saved failure. Activation records when the first input was ready. The caller still
checks whether the assistant may start.

**Sharing an update.** A member can post a plain text progress update directly.
Sharing a final result requires the original result and turn references.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-conversations-children
nice -n 10 npx vitest run --maxWorkers=1 libs/events/conversations/children/test
nice -n 10 npx vitest run --maxWorkers=1 tests/events/children/test
```

Identify a saved request by its event name.

```ts
import { childRequested } from '@opencrane/events-conversations-children/request';

function isRequest(type: string)
{
  return type === childRequested;
}
```

## Where to read more

- [Record details](README.robot.md) gives the sequence and writer checks.
- [Source guide](src/README.md) explains how the modules work together.
- [Publication examples](test/README.md) show the required result references.
