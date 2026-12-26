# Approval request fields

Check the exact call recorded for review before presenting a card.

## What it is responsible for

Reject incomplete references, invalid digests and unexpected fields.

## Main files

- [Request](approval-request.ts) checks the tool, selected account and review.
- [Routine details](routine-approval.ts) checks a saved occurrence and its account revisions.

## How it connects

The [registry](../../../main/src/registry.ts) includes the complete request.
The [approval card](../../../../protocol/tools/approvals/README.md) uses its fields directly.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-tools-approval-requests`.
The [package guide](../README.md) lists the shared tests.
