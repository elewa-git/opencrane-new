# Participant status for an original call

Import the check from `@opencrane/protocol-tools-call-status`.
Import `OriginalCallStatus` from `@opencrane/protocol-tools-call-status/types`.
Import `CallRetry` from `@opencrane/protocol-tools-call-status/retry`.
The [approval route](../../../../apps/server/src/chat/approvals/approvals.ts) checks access
after loading the result. The [reader](../../../tools/approvals/README.robot.md)
owns the decision about a retry.

## Waiting calls

Import `ApprovalFrame` and `ApprovalSettlement` from `@opencrane/protocol-tools-call-status/frames` to
read message names and answers without loading any validators. The retry answer
requires the original request on this Computer. A local timeout grants no permission. Import `waitingSchema`
from `@opencrane/protocol-tools-approvals/waiting`. Server sends
`retained_call_read` to ask about one live call and matches the
`retained_call_status` reply to that read. Only Server sends
`approval_settled` after checking the decision.
Accept only `approval_waiting` with the approval id and non-empty conversation
and turn ids up to 200 characters. A computer can report that it is waiting.
[Tools Approvals](../../../tools/approvals/README.robot.md) checks the actual decision.

## Saved fields

`originalCallStatusSchema` checks the participant status reply for one original Ask
call. It requires the approval and logical request ids, turn and requester ids,
saved request and expiry dates, dated permit attempts and a retry result of
`eligible`, `unknown` or `ended`. Decision, end and dispatch observation dates
appear only when saved. The strict shape has no tool arguments, results or credentials.
Server proceeds with a retry request only for `CallRetry.Eligible`.
The status read has its own route.

[Dispatch fields](../../../events/tools/calls/src/tool-dispatch.ts) supply the saved
outcome, evidence and logical request identifier checks. The reader requires
the approval identifier to match the logical request identifier. Both are required
in this reply even though the dispatch record can omit the approval identifier.

`requestId` is non-empty on each attempt. A saved use can exist without
a start date, observation date, outcome or evidence. The status accepts the
wire value `unknown` when the reader cannot establish that a retry is safe.
Only a separate command can authorise a replacement permit.

## Verification

The [examples](test/original-call.test.ts) check dispatch evidence, incomplete
attempts and strict refusal of private fields. [Server tests](../../../../apps/server/test/tools/approvals/decisions/approval-retry.test.ts)
check the reply over HTTP using the full approval fixtures.
