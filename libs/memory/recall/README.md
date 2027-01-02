# Memory Recall

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Memory Recall

**Answering with saved facts**

Ask for relevant facts → **Check and sign the page** → Use or correct a fact

## What this is

An assistant may read a saved address and later be asked to correct it. This package checks
the facts behind each reply and signs a proof of which revisions the assistant received. The
proof shows what the assistant saw, but gives no permission to change it.

## Where it fits

Server runs these checks when an assistant asks for facts through the Agent Gateway, then
uses the signed proof when the assistant requests a correction.

The assistant asks for facts through the [Agent Gateway](../../../ARCHITECTURE.md).
[Server](../../../apps/server/src/memory/README.md) checks its rights and prepares
the page. This package runs inside Server. It reads the links between facts in
PostgreSQL and asks [History](../history/README.md) whether the page still
matches the saved events. Server supplies the private keys and the deadline.
[Memory read contracts](../../protocol/memory/reads/README.md) name the
revisions that are unavailable. The [tool protocol](../../protocol/tools/requests/README.md)
gives the reply format used to reserve space for the proof.

```mermaid
flowchart LR
  server["apps/server<br/>tool requests"] -.-> recall["libs/memory/recall<br/>private fact delivery"]
  recall -.-> chat["libs/conversations<br/>saved turn details"]
  recall -.-> models["libs/models<br/>live access"]
  recall -.-> history["libs/memory/history<br/>saved page position"]
  recall -.-> store["libs/event-store<br/>delivery records"]
  recall -.-> protocol["libs/protocol<br/>fact status and tool replies"]
  recall -->|reads revisions and links| database["PostgreSQL<br/>fact tables"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Did the page stay unchanged?"} -->|Yes| yesPath["Sign and return it"]
  decision -->|No| noPath["Refuse the page"]
```

- Every earlier fact behind a result is checked, even when only the final fact fits on the
  page.
- Unavailable facts are left out of the proof, and a page is refused if a write or rebuild
  changes it during the checks.
- Work prepared early can be used once, only by the matching signed request, after access is
  checked again.
- Delivery records name the revisions received and leave out the fact text.
- A correction needs a proof matching the current turn and revision, and the member's rights
  are still checked before saving.

## What it is responsible for

- Follow the links from each fact to the earlier facts it used. Read their
  identifiers and status without copying the text of those earlier facts.
- Refuse a page if a write or a rebuild changed it during the checks.
- Record which revisions the turn received so a later change can refer to them.
  Keep the fact text out of that record.
- Sign the returned revisions for this turn. A signature helps identify
  the reply. Server still checks current access before accepting a change.

## Processes it handles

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

## How to run or test it

Run from the repository root. The [record checks](../../../tests/events/memory/test/recorded-context.test.ts)
and [proof tests](../../../apps/server/test/memory/recall/memory-recall-proof.test.ts) run locally.
The reference and delivery tests use the [Server test services](../../../apps/server/README.md#how-to-run-or-test-it).

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-recall
nice -n 10 npx vitest run tests/events/memory/test/recorded-context.test.ts apps/server/test/memory/recall/memory-recall-proof.test.ts
nice -n 10 npm test -- apps/server/test/memory/recall/recall-references.test.ts
```

Before filling a ten-fact page, [preparation](src/preparation.ts) reserves
room for the proof. Server supplies the signing key, verified turn and
saved input generation. The surrounding reply also needs space.

```ts
import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';
import { recallProofBytes } from '@opencrane/memory-recall/proof';

export function reservedBytes(secret: string, context: MemoryContext, inputGeneration: string)
{
  const factLimit = 10;
  return recallProofBytes(secret, context, factLimit, inputGeneration);
}
```

## Where to read more

- [Memory](../README.md) explains how access, history and changes fit together.
- [Initial delivery](../initial-delivery/README.md) checks which facts a private turn may start with.
- [Turn privacy](../turn-privacy/README.md) checks whether the assistant may keep using a fact.
- [Source guide](src/README.md) shows where to check the page and the proof.
- [Implementation guide](README.robot.md) describes the limits and caller checks.
