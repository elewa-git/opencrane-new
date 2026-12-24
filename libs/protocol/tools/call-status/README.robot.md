# Participant status for an original call

Import the check from `@opencrane/protocol-tools-call-status`.
Import `OriginalCallStatus` from `@opencrane/protocol-tools-call-status/types`.
The [approval route](../../../../apps/server/src/chat/approvals.ts) checks access
after loading the result. The [reader](../../../tools/approvals/README.robot.md)
owns the decision about a retry.

## Saved fields

`originalCallStatusSchema` checks the participant status reply for one original Ask
call. It requires the approval and logical request ids, turn and requester ids,
saved request and expiry dates, dated permit attempts and a retry result of
`eligible`, `unknown` or `ended`. Decision, end and dispatch observation dates
appear only when saved. The strict shape has no tool arguments, results or credentials.
The status read has its own route; the approval card shape is unchanged.

`requestId` is non-empty on each attempt. A saved use can exist without
a start date, observation date, outcome or evidence. The status accepts the
wire value `unknown` when the reader cannot establish that a retry is safe.
Only a separate command can authorise a replacement permit.

## Verification

The [examples](test/original-call.test.ts) check dispatch evidence, incomplete
attempts and strict refusal of private fields. [Server tests](../../../../apps/server/test/approvals.test.ts)
check the reply over HTTP using the full approval fixtures.
