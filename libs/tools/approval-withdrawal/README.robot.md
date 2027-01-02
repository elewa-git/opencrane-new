# Withdrawing outdated tool approvals

[Withdrawing outdated tool approvals](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-approval-withdrawal/cancellation` | [src/approval-cancellation.ts](src/approval-cancellation.ts) |
| `@opencrane/tools-approval-withdrawal/invalidation` | [src/approval-invalidation.ts](src/approval-invalidation.ts) |
| `@opencrane/tools-approval-withdrawal/types` | [src/approval-invalidation.types.ts](src/approval-invalidation.types.ts) |

## Contract

- `approvalInvalidation` refuses the check if the caller cannot supply the conversation
  history.
- `ApprovalInvalidationRead` binds the approval to its request, saved position and deadline.
  All permission checks must finish before that deadline.
- `ApprovalConversationSnapshot` records the position covered by a read, even when the read
  returned no rows.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/approval-withdrawal
nice -n 10 npx vitest run libs/tools/approval-withdrawal/test
```
