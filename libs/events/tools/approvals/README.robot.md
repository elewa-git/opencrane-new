# Saved tool approval records

## Event names

Use `ApprovalEventType` from `@opencrane/events-tools-approvals/decision`.
The [registry](../../main/src/registry.ts) uses these six names for the request,
the member's choice, a retry request, expiry, cancellation and permit use.
Keep a retry separate from an initial decision so replay can show both attempts.

## Expiry, retry and use

Import `approvalExpiredDataSchema` and `approvalUsedDataSchema` from
`@opencrane/events-tools-approvals/decision`. Both `approval.expired` and
`approval.retry_requested` carry only the approval ID. For `approval.used`,
the record must also identify the permit.

## Member decisions

Use [`@opencrane/events-tools-approvals/decision`](src/approval-decision.ts) for
`approval.decided`. The strict payload requires non-empty strings `approvalId`
and `decidedBy`. `ApprovalChoice` limits `decision` to `approved` or `rejected`. If supplied, `reason`
must be a non-empty string. This record describes a person’s choice. It grants
no permission to dispatch a tool by itself. Import `ApprovalDecidedData` from
[`@opencrane/events-tools-approvals/decision-types`](src/approval-decision.types.ts)
when only the saved fields are needed.

## Cancellations

`@opencrane/events-tools-approvals` exports the [cancellation checks](src/approval-cancellation.ts)
directly. The [registry](../../main/src/registry.ts) validates the payload of
`approval.cancelled` with `approvalCancelledDataSchema`. It uses [Fields](../../fields/README.md) to require a non-empty
string `approvalId`. The optional `cancelReason` must pass `approvalCancelReasonSchema`.
`ApprovalCancelReason` supplies the accepted reason values. No other field is allowed. A missing reason stays absent. A null reason fails.

## Readers

[Models](../../../tools/approval-record/src/approval-record.ts) sets the end time from the
event envelope. Expiry has its own `approval.expired` event and carries no
cancellation reason. [Protocol](../../../protocol/tools/approvals/src/approvals.ts)
applies the same optional reason to the approval card.

## Verification

The [decision examples](test/approval-decision.test.ts) check both choices,
an empty explanation and extra fields. The [wire examples](test/approval-cancellation.test.ts) list the twelve saved
reasons independently. Run the [package checks](README.md#how-to-run-or-test-it)
and the [registry tests](../../../../tests/events/contracts/test/registry.test.ts) when changing a field.
