# Tool approvals

## What this is

Check the outcome of a tool call and whether the original call is still waiting.
Find requests in the part of the chat a member may see.
If a member approved a booking but the assistant never received an answer,
repeating it could book two appointments. This package checks the evidence
from the first attempt before the member can try again.

## Where it fits

This library runs inside [Server](../../../apps/server/README.md).
The [chat route](../../../apps/server/src/chat/approvals.ts) reads saved
calls through [Tools](../main/README.md). It also asks this package for
[requests](src/requests.ts) from the part of the chat the member can see.
The audit index in PostgreSQL points to saved requests. If the index falls
behind, [Projections](../../projections/main/README.md) helps read the
remaining events up to the position captured when the listing began. The
[computer connection](../../../apps/server/src/chat/bridge-approvals.ts)
asks this package to check each waiting call.
[Models](../../models/main/README.md) supplies the approval and the current
state of the turn. The [Event Store](../../event-store/main/README.md)
reads the saved attempts from NATS JetStream.

```mermaid
flowchart LR
  member["Member in chat"] --> server["Server"]
  server -->|checks a saved call| tools["Tools"]
  tools --> approvals["Tool approvals"]
  server -->|lists requests and checks waiting calls| approvals
  approvals -->|reads the approval and turn| models["Models"]
  approvals -->|reads saved events| store["Event Store on NATS JetStream"]
  approvals -->|looks up request positions| db["PostgreSQL"]
  server -->|checks that the call is still waiting| computer["Original computer"]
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
nice -n 10 npx vitest run apps/server/test/approvals.test.ts apps/server/test/bridge-approvals.test.ts
```

For example, the [route](../../../apps/server/src/chat/approvals.ts) starts with
the requested call id and a deadline. It asks for saved records before proposing
a retry to anyone.

```ts
import { readOriginalCallStatus } from '@opencrane/tools';

const saved = await readOriginalCallStatus(store, silo, logicalRequestId, undefined, readOptions);
```

## Where to read more

- [Tools and accounts](../../../docs/architecture/areas.md#tools-and-accounts) explains the domain.
- [Source guide](src/README.md) links the reader and its callers.
- [Retry rules](README.robot.md) cover matching, expiry and access.
