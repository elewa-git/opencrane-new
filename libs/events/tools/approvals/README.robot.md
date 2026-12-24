# Saved approval cancellations

## Record and replay

`@opencrane/events-tools-approvals` exports the [cancellation checks](src/approval-cancellation.ts)
directly. The [registry](../../main/src/registry.ts) validates the payload of
`approval.cancelled` with `approvalCancelledDataSchema`. It uses [Fields](../../fields/README.md) to require a non-empty
string `approvalId`. The optional `cancelReason` must pass `approvalCancelReasonSchema`.
`ApprovalCancelReason` supplies the accepted reason values. No other field is allowed. A missing reason stays absent. A null reason fails.

## Readers

[Models](../../../models/main/src/approval-record.ts) sets the end time from the
event envelope. Expiry has its own `approval.expired` event and carries no
cancellation reason. [Protocol](../../../protocol/main/src/approvals.ts)
applies the same optional reason to the approval card.

## Verification

The [wire examples](test/approval-cancellation.test.ts) list the twelve saved
reasons independently. Run the [package checks](README.md#how-to-run-or-test-it)
and the [registry tests](../../main/test/registry.test.ts) when changing a field.
