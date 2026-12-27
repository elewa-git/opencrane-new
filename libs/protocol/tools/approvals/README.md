# Tool approval cards

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Tool messages](../README.md) › Tool approval cards

**Approving an assistant's action**

Assistant proposes a call → **Member reviews the card** → Server confirms the decision

## What this is

An assistant may want to send a note to a customer, and a member should see the account and
destination first. This package checks the card they review, the choices they can make and
the reply after they decide.

## Where it fits

Web uses the checks to show cards and keep the token needed for a reply, while Server checks
who is acting and whether the request is still open.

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

### Business logic

```mermaid
flowchart TD
  decision{"Has Server checked the evidence?"} -->|Yes| yesPath["Retry may be available"]
  decision -->|No| noPath["Retry stays unavailable"]
```

- The review shows which tool, account and data the request would use.
- Approving, refusing or asking to retry requires the id of the reviewed request.
- The member's choices stay separate from the history of earlier attempts.
- After a lost reply the outcome may be uncertain, and a retry is available only once Server
  has checked the evidence for that call.
- Web refreshes the cards after Server confirms the decision, and these checks grant no
  permission on their own.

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
