# Tool approvals

## What this is

Check the outcome of a tool call and whether the original call is still waiting.
Find requests in the part of the chat a member may see.
If a member approved a booking but the assistant never received an answer,
repeating it could book two appointments. This package checks the evidence
from the first attempt before the member can try again.

## Where it fits

This library runs inside [Server](../../../apps/server/README.md).
The [chat route](../../../apps/server/src/chat/approvals/approvals.ts) reads saved
calls through [the status reader](src/original-call-status.ts). It lists
[requests](src/requests.ts) from the part of the chat the member can see.
The audit index in PostgreSQL points to saved requests. If the index falls
behind, [Projections](../../projections/main/README.md) helps read the
remaining events up to the position captured when the listing began. The
[computer connection](../../../apps/server/src/chat/approvals/bridge-approvals.ts)
asks this package to check each waiting call.
[Models](../../models/main/README.md) supplies the approval and the current
state of the turn. The [Event Store](../../event-store/main/README.md)
reads the saved attempts from NATS JetStream.
[Decision events](../../events/decisions/README.md) identify tool permission and dispatch.
[Call status](../../protocol/tools/call-status/README.md) describes the attempt
dates and retry result that can appear in the participant's reply.

```mermaid
flowchart LR
  server["apps/server<br/>chat and computer connection"] -.-> approvals["libs/tools/approvals<br/>saved and waiting calls"]
  approvals -.-> contracts["Events and Protocol<br/>dispatch and reply fields"]
  approvals -.-> models["libs/models<br/>approval and turn state"]
  approvals -.-> store["libs/event-store<br/>saved attempts"]
  approvals -.-> projections["libs/projections<br/>events after indexing"]
  approvals -->|looks up request positions| db["PostgreSQL<br/>audit index"]
  server -->|checks whether the call still waits| computer["Computer<br/>original agent runtime"]
```

## What it is responsible for

- Find requests in the member’s history and check each against the saved event.
- Match an attempt to the recorded decision and the tool call it allowed.
- Check that the approved turn and the original computer are still active.
- Match the [waiting call](src/waiting.ts) to the saved request before a retry.
- Tell Server whether another attempt is possible. Server checks who may see
  the result. A request to try again still needs a separate decision.

## Processes it handles

**A member opens a chat.** Server checks access and asks for approval
requests from the first position the member may read. A request that has
yet to reach the audit index can still appear. If an index entry points to
the wrong event, the listing fails before Server shows the cards.

**A member checks a call after a connection failure.** Server loads its
[history](src/original-call-status.ts) and checks the member’s current access.
If the first attempt never reached the tool, Server can check whether the
original computer still holds that call. An expired approval ends the wait.
If the records do not show what happened, the member cannot retry from that result.

## How to run or test it

Run from the repository root with the [test services](README.robot.md#tests).

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-approvals
nice -n 10 npx vitest run libs/tools/approvals/test
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/approvals.test.ts \
  apps/server/test/tools/approvals/decisions apps/server/test/conversations/turns/tools/bridge-approvals.test.ts
```

Read the saved attempts before checking the live computer. Passing
`undefined` means the computer has yet to confirm the call. The
[route](../../../apps/server/src/chat/approvals/approvals.ts) must still check the
requester’s access before showing the result.

```ts
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readOriginalCallStatus } from '@opencrane/tools-approvals';

export function inspectCall(store: EventStore, silo: string, approvalId: string)
{
  const source = { store, silo };
  return readOriginalCallStatus(source, approvalId, undefined);
}
```

## Where to read more

- [Tools and accounts](../README.md) shows how discovery and account checks fit together.
- [The domain map](../../../docs/architecture/areas.md#tools-and-accounts) explains who decides access.
- [Source guide](src/README.md) links the reader and its callers.
- [Retry rules](README.robot.md) cover matching, expiry and access.
- [Proof tests](test/README.md) check which failures rule out a repeated call.
