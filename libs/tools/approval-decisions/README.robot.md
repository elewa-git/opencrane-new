# Ask a member to approve a tool call

[Ask a member to approve a tool call](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-approval-decisions` | [src/approvals.ts](src/approvals.ts) |

## Contract

- `approvalDecision` checks every argument and ties the approval id to the call, so a retry
  reuses the same request.
- `readApproval` rebuilds a request from its history and records expiry or cancellation unless
  the caller defers writes. `ApprovalNotFound` does not expose the approval id, tool or
  arguments.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/approval-decisions
```
