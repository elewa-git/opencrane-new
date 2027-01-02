# Turn Membership and Thread Checks

[Turn Membership and Thread Checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-admission-authority` | [src/turn-authority.ts](src/turn-authority.ts) |
| `@opencrane/conversations-admission-authority/threads` | [src/turn-threads.ts](src/turn-threads.ts) |

## Contract

- `BudgetAdmissionRejected` keeps the spending stop identifier so the caller can trace the
  refusal to its cause.
- `requireThreadOwner` detects a different recorded owner or turn, while
  `requireFreshPrivateThread` covers sessions that require isolation.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/admission/authority
```
