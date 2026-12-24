# Model call reviews

## What this is

Check model call evidence and the receipts for reviewed charges.
When the final cost is missing, an owner or administrator can review the
available evidence on the Spending page.

## Where it fits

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
