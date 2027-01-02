# Approval messages

Import the checks from `@opencrane/protocol-tools-approvals`.
For type-only use, import `ApprovalCard`, `ApprovalPage` or `ApprovalDecision`
from `@opencrane/protocol-tools-approvals/types`.

## Computer notices

Import `waitingSchema` from `@opencrane/protocol-tools-approvals/waiting`.
It accepts only a waiting notice with the approval id, conversation id and turn id.
[Call status](../call-status/README.robot.md) defines the message names and the
approval identifier. The notice cannot approve a call.

## Review and cards

`approvalReviewSchema` checks the action, tool, target, data, destination,
account and consequence. Each field accepts up to 8,000 characters.
Only the target can be empty. The writer checks for missing arguments.
[Models](../../../tools/approval-decisions/src/approval-cards.procedure.ts) verifies the review digest
before returning the card.

`approvalCardsSchema` checks the list. A missing permit history or cancellation
reason is valid for older records. If present, each use must have a permit id
and a UTC timestamp. The optional `toolReplied` flag records evidence of a
reply. The separate `canRetry` flag controls the retry action.
`approvalPageSchema` pairs the cards with the conversation's `csrf` token.

## Decision and confirmation

`approvalDecisionSchema` accepts only the reviewed `approvalId` and a
`decision` of `approved`, `rejected` or `retry`. The signed-in session
identifies the member. [Server](../../../../apps/server/src/chat/approvals/approvals.ts)
checks the request and access again before the write.

A refusal with `approvalStepUpRequired` means the session lacks recent
verification. A successful decision still needs its own confirmation.
`approvalDecisionReceiptSchema` needs only the `appended` status from
[Record](../../record/receipts/README.robot.md). A lasting permission
change also needs the saved position and uses its own request.

## Verification

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-approvals`.
The [examples](test/approvals.test.ts) cover older cards, invalid timestamps,
partial pages, decision fields and missing confirmations.
