# Model call reviews

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Model and spending contracts](../README.md) › Model call reviews

**Settling a disputed model charge**

Open a disputed call → **Check its evidence and receipt** → Submit a decision to Server

## What this is

Sometimes a model call finishes without a final cost. An owner or administrator can then
review the evidence on the Spending page. This package checks the call details, the evidence
and any saved decision before they are shown.

## Where it fits

Web checks each Server reply here before displaying it, and Server remains responsible for
access and for reading the records.

These [model contracts](../README.md) describe the public part of a review.
The [Server routes](../../../../apps/server/src/effects/README.md) check access
and read the records. [Web state](../../../../apps/web/state/models/spending/README.md)
checks each reply here before a component shows it. The checks run in memory
and cannot grant access, save a decision or change a budget.

```mermaid
flowchart LR
  web["Web spending store"] -.-> review["Call review checks"]
  tests["Server route tests"] -.-> review
  review -.-> recorded["Events call outcomes and evidence"]
  review -.-> choices["Spending states"]
  review -.-> ids["Event record IDs"]
  review -.-> fields["Event amounts and digests"]
  review -.-> zod["Zod field checks"]
```

### Business logic

- Server decides whether the evidence is enough, and a refusal includes a status the page
  can read.
- After a lost reply, the administrator can reopen the call and look for a saved receipt.
- The original decision stays separate from the current charge because the budget may still
  be applying it.

## What it is responsible for

- Check each call, its observed usage and any evidence for the final price.
- Keep the original decision receipt separate from the current charge.
- Read the status when the server refuses a proposed decision.

## Processes it handles

An administrator opens the list and selects a disputed charge. The detail
reply includes the token needed to submit a decision. A provider receipt
can show a charge, while a dispatch record can show that a call never left
the system. The server decides whether that evidence is enough.

If the reply is lost, the administrator can reopen the call. A saved receipt
shows who decided and when. The budget may still be applying the decision.

## How to run or test it

Run these checks at the repository root with workspace dependencies installed.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-models-effects
nice -n 10 npx vitest run libs/protocol/models/effects/test
```

Check the conflict reply before deciding what to display.

```ts
import { resolutionConflictSchema } from '@opencrane/protocol-models-effects';

const reply = { status: 'held' };
const conflict = resolutionConflictSchema.parse(reply);
```

## Where to read more

See the [exact response fields](README.robot.md), [source guide](src/README.md)
and [contract tests](test/README.md). The [spending reports](../spending/README.md)
show the history of charges across calls.
