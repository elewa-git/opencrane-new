# Tool approval records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Tool events](../README.md) › Tool approval records

**Approving an assistant's tool call**

Member reviews the call → **Check the recorded answer** → Caller checks if it can run

## What this is

After a member approves or rejects a tool call, others need to know who decided and what
they chose. Work may also stop before anyone answers. This package checks both kinds of
record so an approval card can explain what happened.

## Where it fits

[Events](../../README.md) owns the saved format. [Models](../../../tools/approval-record/src/approval-record.ts)
reads the records while rebuilding a card. [Protocol](../../../protocol/tools/approvals/src/approvals.ts)
checks the reason the website can show. These checks run
in memory. The package opens no connection and writes no events.

```mermaid
flowchart LR
  events["Event registry<br/>saved records"] -.-> cancellation["Tool approvals<br/>decisions and cancellations"]
  models["Models<br/>rebuild a card"] -.-> cancellation
  protocol["Protocol<br/>check the reply"] -.-> cancellation
  cancellation -.-> fields["Event fields<br/>non-empty identifier"]
  cancellation -.-> zod["Zod<br/>validate values"]
```

### Business logic

- An approval does not run the tool, because the caller must still check whether it can run.
- Cancellation and expiry are recorded separately, and each must identify the approval it
  ended.
- A recognised cancellation reason can appear on the card, while an older record without one
  leaves it absent.
- When an approval is used, the record identifies the permit that used it.

## What it is responsible for

- Check the approval identifier and the member who made the decision.
- Preserve an optional explanation from the member.
- Require the identifier of the cancelled or expired approval.
- Identify the permit that used an approval.
- Recognise a saved reason when one exists.
- Reject extra fields and keep expiry separate from cancellation.

## Processes it handles

A member approves a [reviewed call](../approval-requests/README.md). The [decision check](src/approval-decision.ts)
requires the member and approval identifiers. The event records what the
member chose. The caller must still check whether the tool can run.

A turn stops. The [approval reader](../../../tools/approval-record/src/approval-record.ts)
finds the saved cancellation and checks its fields. A card can then show the
recorded reason. If the record has no reason the reader leaves it absent.
The [approval rules](../../../tools/approval-decisions/src/approvals.ts) decide when
to cancel an approval.

## How to run or test it

Run these checks at the repository root. They require no running services.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-approvals
nice -n 10 npx vitest run libs/events/tools/approvals/test libs/protocol/tools/approvals/test/approvals.test.ts
```

```ts
import { approvalCancelledDataSchema } from '@opencrane/events-tools-approvals';

const saved = { approvalId: 'appr_1', cancelReason: 'turn_stopped' };
const cancellation = approvalCancelledDataSchema.parse(saved);
```

## Where to read more

- [Saved fields](README.robot.md) describes both formats.
- [Tool approvals](../../../tools/approvals/README.md) explains how a person responds.
- [Event catalogue](../../../../docs/architecture/events.md) lists the readers of each event.
