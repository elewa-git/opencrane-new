# Approval request contracts

## Reviewed call

Import `toolApprovalRequestedDataSchema` from `@opencrane/events-tools-approval-requests`.
The saved `tool.approval_requested` payload identifies the approval, conversation,
turn, assistant, requester, tool, server, account and policy sequence. The tool
revision and schema digest bind it to the reviewed version. The argument digest
uses `lossless-json-v1`. Raw arguments are not accepted.

The request requires an expiry, a step-up flag and a digest of the review text.
The review has at most 32,768 characters. A missing-fields list can name at
most 20 fields. A dispatch binding may accompany the request.

## Optional Routine details

Only the complete approval request is public. Its optional `routine` field ties
the occurrence, thread and payer to the recorded profile, connection, selection
and company account. Revisions are positive integers. Validation neither
schedules a run nor changes how a request is authorised.

## Verification

[Privacy checks](../../../../tests/events/registry/test/security-rules.test.ts)
exercise the argument digest and assistant reference. The
[approval card tests](../../../protocol/tools/approvals/test/approvals.test.ts)
check which fields the member can see.
