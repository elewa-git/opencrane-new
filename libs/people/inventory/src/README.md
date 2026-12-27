# Inventory sources

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [People and access](../../README.md) › [Member access review](../README.md) › Inventory sources

Start with the main inventory because it gathers direct, group and assistant access into one
review.

## Main files

- [inventory.ts](inventory.ts) — Collect a member's access and responsibilities for review
- [models](models/README.md) — Describe the records compared during a review
- [review-inputs.procedure-step.ts](review-inputs.procedure-step.ts) — Read the records and say whether they are complete
- [recorded-access.logic.ts](recorded-access.logic.ts) — Find the memberships and grants that still apply
- [feature-absence.procedure-step.ts](feature-absence.procedure-step.ts) — Tell confirmed absence from an incomplete check
- [membership-progress.ts](membership-progress.ts) — Load receipts showing membership change
  progress
- [read-counts.ts](read-counts.ts) — Report confirmed directory and invitation totals
- [retained-content.ts](retained-content.ts) — Summarise retained content and detect changes
  during review

[Verification](../README.robot.md#verification)
