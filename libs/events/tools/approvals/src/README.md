# Approval fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Tool approval records](../README.md) › Approval fields

**Approving an assistant's tool call**

Member makes a choice → **Check the saved answer** → Update the approval card

An approval card should show the right person's choice against the right request. This
source folder defines the saved fields for decisions, expiry, use and cancellation. Readers
check them before showing the result.

## What it is responsible for

Check who made each choice and which approval it belongs to.
Accept a cancellation with a recognised reason or an older record without one.
Leave the decision to cancel to the caller.

## Main files

[approval-decision.ts](approval-decision.ts) checks a member’s choice, expiry and use.
[approval-decision.types.ts](approval-decision.types.ts) derives the saved fields from that check.
[approval-cancellation.ts](approval-cancellation.ts) defines the reason values, their check and the
record that holds it.

## How it connects

The [registry](../../../main/src/registry.ts) checks the record. The
[card contract](../../../../protocol/tools/approvals/src/approvals.ts) checks the reason.

### Business logic

- Each choice must identify the member and the approval it belongs to.
- The caller decides when to cancel.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
