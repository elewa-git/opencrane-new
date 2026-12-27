# Unfinished side conversations

## What this is

Index unfinished requests to start side conversations so Server can find them after an interruption.
A side conversation is also called a child conversation. The first message
can be saved while the request still needs confirmation.

## Where it fits

In [Conversation projections](../README.md), the
[Ops worker](../../../../apps/ops/src/projector/README.md) reads the log and
updates a PostgreSQL table alongside the conversation feed. Each has its own
saved position. The [recovery reader](../../../conversations/main/src/turns/children/recover-child-requests.ts)
uses the table to locate an earlier request. It checks the original event
and current access before deciding whether work can continue.

```mermaid
flowchart LR
  log["Event log"] -->|saved requests and results| worker["Ops worker"]
  worker -->|one event and position| index["Child requests"]
  index -.->|check fields and writer| events["Conversation records"]
  index -->|identifiers and failed attempts| db["PostgreSQL"]
  db -->|unfinished requests| reader["Server recovery"]
  reader -->|verify the original request| log
```

## What it is responsible for

- Keep the original event ID and position of each unfinished request.
- Record an unsuccessful attempt and retain the reference to its failure.
- Clear the failure only for a matching retry at the next attempt.
- Remove the request after a matching activation confirms the first input.

## Processes it handles

**A start fails.** The failed request stays in the index. A later retry
must match the named failure before recovery can consider the request again.

**The worker restarts.** Replaying a duplicate request keeps the original
position. Rebuilding the table starts no chat and copies no text into it.

## How to run or test it

From the repository root, use a disposable PostgreSQL server whose
`PG_TEST_URL` permits the test to create and drop its own database.

```sh
nice -n 10 npm run typecheck -w @opencrane/projections-conversations-children
nice -n 10 npx vitest run --maxWorkers=1 libs/projections/conversations/children/test
```

The worker uses the existing projection runner.

```ts
import { childRequests } from '@opencrane/projections-conversations-children';
import type { ProjectionRunner } from '@opencrane/projections/runner';

async function updateRequests(runner: ProjectionRunner)
{
  await runner.initialise(childRequests);
  await runner.run(childRequests);
}
```

## Where to read more

- [Source](src/README.md) explains the updates to one request.
- [Tests](test/README.md) cover retries, replay and event order.
- [Storage and rebuilds](README.robot.md) describes how to rebuild just this table.
