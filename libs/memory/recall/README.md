# Memory Recall

## What this is

Check the facts behind a Recall reply and prove which revisions an assistant received.
An assistant may use a fact when preparing a correction. A later request
needs to show which revision the assistant saw, even if that fact has since
changed.

## Where it fits

The assistant asks for facts through the [Agent Gateway](../../../ARCHITECTURE.md).
[Server](../../../apps/server/src/memory/README.md) checks its rights and prepares
the page. This package runs inside Server. It reads the links between facts in
PostgreSQL and asks [History](../history/README.md) whether the page still
matches the saved events. Server supplies the private keys and the deadline.

```mermaid
flowchart LR
  server["apps/server<br/>requests and reports"] -.-> recall["libs/memory/recall<br/>private fact delivery"]
  recall -.-> chat["libs/conversations<br/>saved turn details"]
  recall -.-> rights["libs/authz<br/>current permissions"]
  recall -.-> people["libs/people<br/>active members"]
  recall -.-> history["libs/memory/history<br/>saved page position"]
  recall -.-> store["libs/event-store<br/>delivery and withdrawal"]
  recall -->|reads revisions and links| database["PostgreSQL<br/>fact tables"]
```

## What it is responsible for

- Check current membership and the running computer before preparing the
  initial facts for a private turn.
- Follow the links from each fact to the earlier facts it used. Read their
  identifiers and status without copying the text of those earlier facts.
- Refuse a page if a write or a rebuild changed it during the checks.
- Record which revisions the turn received so a later change can refer to them.
  Keep the fact text out of that record.
- [Check reports](src/report-memory.ts) against the saved chat and assistant.
  Keep private output from shared and routine work out of saved history.
- [Withdraw facts](src/withdrawal/README.md) from the original turn after
  a correction, deletion, expiry or confirmed loss of access.
- Sign the returned revisions for this turn. A signature helps identify
  the reply. Server still checks current access before accepting a change.

## Processes it handles

**A private turn starts.** Server supplies the requester and the turn. Recall
checks the keys and the person's access before choosing facts. It records
the revisions and checks access again before releasing the text once.
This path runs inside Server without a network request to a tool.

**An agent makes a Memory request.** Server can ask this package to read the
history while the agent is waiting for its tool call to be signed. Only the
matching call can use that work, and only once. Server checks access again
when the signed request arrives.

**An assistant reads a page.** A saved delivery preference may depend on
a previous address. The reader checks both records, even if only the
preference fits on the page. It leaves unavailable facts out of the proof.

**An assistant corrects a fact.** Server checks the proof against the
current turn and the revision being corrected. [Memory changes](../changes/README.md)
then checks the fact and the member's rights before saving a correction.

**A member loses access.** Recall checks the saved membership and permissions.
A delayed permission update alone cannot prove that access ended. If the
person did lose access, Recall records which turn must stop using the facts.
Recall checks the saved withdrawal against the original private turn.
Server sends Stop to the matching computer.

## How to run or test it

Run from the repository root. The [record checks](../../events/main/test/recorded-context.test.ts)
and [proof tests](../../../apps/server/test/memory/recall/memory-recall-proof.test.ts) run locally.
The reference and delivery tests use the [Server test services](../../../apps/server/README.md#how-to-run-or-test-it).

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-recall
nice -n 10 npx vitest run libs/events/main/test/recorded-context.test.ts apps/server/test/memory/recall/memory-recall-proof.test.ts
nice -n 10 npm test -- apps/server/test/memory/recall/recall-references.test.ts apps/server/test/memory-initial-delivery.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery/initial
```

Before filling a ten-fact page, [preparation](src/preparation.ts) reserves
room for the proof. Server supplies the signing key, verified turn and
saved input generation. The surrounding reply also needs space.

```ts
import type { MemoryContext } from '@opencrane/memory/tool-context';
import { recallProofBytes } from '@opencrane/memory-recall/proof';

export function reservedBytes(secret: string, context: MemoryContext, inputGeneration: string)
{
  const factLimit = 10;
  return recallProofBytes(secret, context, factLimit, inputGeneration);
}
```

## Where to read more

- [Memory](../README.md) explains how access, history and changes fit together.
- [Source guide](src/README.md) shows where to check the page and the proof.
- [Implementation guide](README.robot.md) describes the limits and caller checks.
