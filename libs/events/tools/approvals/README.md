# Tool approval cancellations

## What this is

Check the record that closes a tool approval. For example, when a member stops
a turn, the approval card can explain why the tool can no longer run.
An older record may say only which approval was cancelled.

## Where it fits

[Events](../../README.md) owns the saved format. [Models](../../../models/main/src/approval-record.ts)
reads the cancellation while rebuilding a card. [Protocol](../../../protocol/main/src/approvals.ts)
checks the reason the website can show. These checks run
in memory. The package opens no connection and writes no events.

```mermaid
flowchart LR
  events["Event registry<br/>saved records"] -.-> cancellation["Tool approvals<br/>cancellation fields"]
  models["Models<br/>rebuild a card"] -.-> cancellation
  protocol["Protocol<br/>check the reply"] -.-> cancellation
  cancellation -.-> fields["Event fields<br/>non-empty identifier"]
  cancellation -.-> zod["Zod<br/>validate values"]
```

## What it is responsible for

- Require the identifier of the cancelled approval.
- Recognise a saved reason when one exists.
- Reject extra fields and keep expiry separate from cancellation.

## Processes it handles

A turn stops. The [approval reader](../../../models/main/src/approval-record.ts)
finds the saved cancellation and checks its fields. A card can then show the
recorded reason. If the record has no reason the reader leaves it absent.
The [approval rules](../../../models/main/src/approvals.ts) decide when
to cancel an approval.

## How to run or test it

Run these checks at the repository root. They require no running services.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-approvals
nice -n 10 npx vitest run libs/events/tools/approvals/test libs/protocol/main/test/approvals.test.ts
```

```ts
import { approvalCancelledDataSchema } from '@opencrane/events-tools-approvals';

const saved = { approvalId: 'appr_1', cancelReason: 'turn_stopped' };
const cancellation = approvalCancelledDataSchema.parse(saved);
```

## Where to read more

- [Cancellation fields](README.robot.md) describes the saved format.
- [Tool approvals](../../../tools/approvals/README.md) explains how a person responds.
- [Event catalogue](../../../../docs/architecture/events.md) lists the readers of each event.
