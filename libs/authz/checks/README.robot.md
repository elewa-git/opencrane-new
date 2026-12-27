# Access checks at the moment of action

[Access checks at the moment of action](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/authz-checks/authority` | [src/authority.ts](src/authority.ts) |
| `@opencrane/authz-checks/member-state-types` | [src/member-state-types.ts](src/member-state-types.ts) |

## Contract

- `currentAuthority` and `requirePermissions` belong to the main access contract, while
  `authorityFence` and `conversationAccessFence` cover checks tied to stream positions.
- Elapsed time is measured on the caller's monotonic clock, and an earlier caller deadline is
  kept when an operation limit applies.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/authz/checks
nice -n 10 npx vitest run libs/authz/checks/test
```
