# Ask a member to approve a tool call

[Ask a member to approve a tool call](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-approval-decisions` | [src/approvals.ts](src/approvals.ts) |
| `@opencrane/tools-approval-decisions/cards` | [src/approval-cards.procedure.ts](src/approval-cards.procedure.ts) |
| `@opencrane/tools-approval-decisions/review` | [src/approval-review.logic.ts](src/approval-review.logic.ts) |

## Contract

- `approvalDecision` checks every argument and ties the approval id to the call, so a retry
  reuses the same request.
- `readApproval` rebuilds a request from its history and records expiry or cancellation unless
  the caller defers writes. `ApprovalNotFound` does not expose the approval id, tool or
  arguments.
- `approvalCards` refuses a card whose saved review no longer matches its digest.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/approval-decisions
```
