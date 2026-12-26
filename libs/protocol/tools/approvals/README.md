# Tool approval cards

## What this is

Check a tool request, the choices a member can make and the reply after a decision.
For example, a member can review the account and destination before letting
an assistant send a note to a customer.

## Where it fits

This [Tools contract](../README.md) runs in the browser and on the server.
The [Web store](../../../../apps/web/state/tools/approvals/README.md) checks
the cards and keeps the token needed for a reply.
[Server](../../../../apps/server/src/chat/approvals/approvals.ts) checks who is acting
and whether the request is still open. The checks here require no network
connection and grant no permission on their own.

```mermaid
flowchart LR
  web["Web<br/>review store"] -.-> contract["Protocol Tools<br/>approval cards"]
  server["Server<br/>decision request"] -.-> contract
  models["Models<br/>saved review"] -.-> contract
  contract -.-> events["Events<br/>request id and cancellation"]
  contract -.-> status["Call status<br/>message names and request id"]
  contract -.-> record["Record<br/>save confirmation"]
```

## What it is responsible for

- Check which [turn is waiting](src/waiting.ts) before Server reads a saved decision.
- Check the review, including which tool, account and data the request would use.
- Keep a member's choices separate from the history of earlier attempts.
- Require the reviewed request id when a member approves, refuses or asks to retry.
- Check that Server confirmed the decision before Web refreshes the cards.

## Processes it handles

The requester opens a conversation and reviews a pending call.
If a reply was lost, the card may show an uncertain outcome. A retry is
available only when Server has checked the evidence for that call.
The [call status](../call-status/README.md) describes individual attempts.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/approvals/test` from the root.
For example, the decision must refer to the full digest of the reviewed request.

```ts
import { approvalDecisionSchema } from '@opencrane/protocol-tools-approvals';

const decision = { approvalId: 'short', decision: 'approved' };
const result = approvalDecisionSchema.safeParse(decision);
// result.success is false.
```

## Where to read more

- [Approval API](../../../../docs/api/approvals.md) explains access and retries.
- The [field guide](README.robot.md) describes the saved evidence a card can show.
- [Source](src/README.md) and [tests](test/README.md) show the message checks.
