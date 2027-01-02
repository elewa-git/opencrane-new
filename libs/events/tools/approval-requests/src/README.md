# Approval request fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Tool approval requests](../README.md) › Approval request fields

**Approving an assistant's tool call**

Tool call needs approval → **Validate the review details** → Show the approval card

A member should see the exact call they are being asked to approve. This source folder
checks the tool, the selected account and the review before a card appears. If the request
includes Routine details, the saved occurrence and its account revisions are checked too.

## What it is responsible for

Reject incomplete references, invalid digests and unexpected fields.

## Main files

- [Request](approval-request.ts) checks the tool, selected account and review.
- [Routine details](routine-approval.ts) checks a saved occurrence and its account revisions.

## How it connects

The [registry](../../../main/src/registry.ts) includes the complete request.
The [approval card](../../../../protocol/tools/approvals/README.md) uses its fields directly.

### Business logic

- Passing these checks does not approve the call, because the member's answer is recorded
  separately.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-tools-approval-requests`.
The [package guide](../README.md) lists the shared tests.
