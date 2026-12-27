# Saved tool calls

## Listing approval requests

Only the [chat route](../../../apps/server/src/chat/approvals/approvals.ts) imports
`@opencrane/tools-approvals/requests`. After checking membership, it passes
the first position the member may read and a ten-second deadline to
[approvalRequestEvents](src/requests.ts). Server still asks Models for the
current state of each request and limits shared child cards to the requester.

Capture the end of the log before reading the audit checkpoint in PostgreSQL.
Read positions from `audit_entries` up to the earlier of those two positions.
Check the event id, silo, type, approval subject and conversation against the
saved event. Refuse an invalid checkpoint or mismatched reference. Then read
the events after the checkpoint up to the captured position, starting no
earlier than the member’s history allows. The event reads use the remaining
time. The two SQL queries have no separate deadline.

## Which attempts can still run

Read the states from the [approval card contract](../../protocol/tools/approvals/src/approvals.ts).
A denial, cancellation or expiry ends the call. When the outcome is uncertain,
offer a retry only for a single attempt that can be proved unsent and is still
held on the original computer. Recheck the deadline when its reply arrives.

## Read order

Import `readOriginalCallStatus` from `@opencrane/tools-approvals`.
The [chat route](../../../apps/server/src/chat/approvals/approvals.ts) uses this reader directly.
The [reader](src/original-call-status.ts) needs `ApprovalHistory` with the
event store and silo, the request id and any live computer reply. Pass a
deadline or `ActivityReadOptions` to share the caller’s time limit.
Without either the reader uses ten seconds. It reads the approval,
then the decision stream for each valid permit id, then the turn activity.
[Decision events](../../events/decisions/README.md) identify the saved permission
and dispatch. Only an allowed MCP request can establish the outcome of a
tool call. A missing or mismatched observation leaves the outcome unconfirmed.
Use [the participant contract](../../protocol/tools/call-status/README.robot.md)
for the fields in `OriginalCallStatus`.
Models supplies [approval reads](../approval-decisions/src/approvals.ts),
[activity reads and options](../../models/decisions/activity/src/decision-activity.ts),
[the invalidation rule](../approval-withdrawal/src/approval-invalidation.ts) and
[timestamp conversion](../approval-record/src/approval-record.ts).

The [route](../../../apps/server/src/chat/approvals/approvals.ts) checks current access
even after a failed history read. Only the original requester may see the
result, in the same conversation and within their permitted history.
Only then does Server ask the [computer](../../../apps/server/src/chat/approvals/bridge-retained-call.ts)
for a `RetainedCall`. Import `ReadRetainedCall` and `RetainedCall` from
`@opencrane/tools-approvals/types`.
The [callback](src/requests.types.ts) takes the approval,
assistant and computer ids. Missing evidence leaves retry uncertain.
`approvalRetryStatus` checks the requester and conversation before calling
`updateLiveStatus`. A status read appends no event.

## Retry conditions

A cancelled, denied or expired approval, a later invalidation, an ended
turn or a replacement computer produces `ended`.
For `eligible`, the approval must be `outcome_unknown` with exactly one attempt.
The matching decision and dispatch record must prove `not_dispatched` with
`connection_refused` or `adapter_dispatch_refused`. The status reader and
bridge both use `provedUnsent` from `@opencrane/tools-approvals`. A gateway
refusal alone (`dispatch_refused`) does not meet this condition.

The computer reply must name the same approval, conversation, turn, call,
server, connection, tool, computer and generation. Its expiry must be in the
future and no more than five seconds away. Missing proof leaves retry `unknown`.

## Waiting calls

The [bridge](../../../apps/server/src/chat/approvals/bridge-approvals.ts) uses
`@opencrane/protocol-tools-call-status/waiting` to check the message and
`@opencrane/tools-approvals/waiting` to check the recorded call.
Import `Waiting`, `ApprovalPositions` and
`CheckedApprovalPositions` from `@opencrane/tools-approvals/types`. A policy
position is required once the service is known. The [checks](src/waiting.ts) match
the approval, assistant, conversation and turn before the bridge reads
the decision. The signal uses the participant's approval id and limits each
saved chat and turn id to 200 characters. It cannot supply an outcome.
A change in the approval, computer, conversation, participation
or policy stream makes the bridge check again. Expiry also forces a check.
Use the positions from before the read to notice a change during it.

A retry needs a saved request from Server and an approved state. The reader
checks the latest event against [the approval names](../../events/tools/approvals/src/approval-decision.ts)
and checks the writer against [the envelope](../../events/envelope/src/envelope.ts).
The earlier decision and dispatch record must both come from Models.
`hasSavedNonDispatch` checks one refusal before dispatch on the same
unexpired call. Server still reads the approval and conversation histories,
sends any saved Stop and rechecks the computer before sending a retry.

## Tests

[Proof tests](test/retry.test.ts) cover all outcome and evidence pairs
and missing fields without starting a service.
They also require a current approval and a final
retry request from Server before checking the dispatch evidence.
The following tests use local PostgreSQL, NATS and OpenFGA fixtures.
[Listing tests](../../../apps/server/test/tools/approvals/approval-listing-reads.test.ts) cover
a large history and a stopped audit projection.
[Route tests](../../../apps/server/test/tools/approvals/decisions/approval-retry.test.ts) check lost access,
a different recorded call, a missing decision and a retry across two tabs.
[Bridge tests](../../../apps/server/test/conversations/turns/tools/bridge-approvals.test.ts) cover
replacement computers and unproved dispatch outcomes.
[Retained calls](../../../apps/server/test/conversations/bridge/bridge-retained-call.test.ts)
check the computer generation.
