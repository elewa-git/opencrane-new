# Access checks at the moment of action

[Access checks at the moment of action](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/authz-checks/authority` | [src/authority.ts](src/authority.ts) |
| `@opencrane/authz-checks/authority-deadline` | [src/authority-deadline.logic.ts](src/authority-deadline.logic.ts) |
| `@opencrane/authz-checks/member-state-types` | [src/member-state-types.ts](src/member-state-types.ts) |
| `@opencrane/authz-checks/access-changes` | [src/access-changes.logic.ts](src/access-changes.logic.ts) |
| `@opencrane/authz-checks/permission-refusals` | [src/permission-refusals.logic.ts](src/permission-refusals.logic.ts) |
| `@opencrane/authz-checks/models/authority-start` | [src/models/authority-start.model.ts](src/models/authority-start.model.ts) |
| `@opencrane/authz-checks/models/authority-permissions` | [src/models/authority-permissions.model.ts](src/models/authority-permissions.model.ts) |

## Contract

- `currentAuthority` is the main access check. `authorityFence` and `conversationAccessFence`
  cover checks tied to stream positions.
- `requirePermissions` throws `AuthorityRefused` for a confirmed denial, even when another check
  failed. A failed check alone throws a plain error.
- `isAuthorityChanged` accepts an `Error` or the text saved after an uncertain append.
  Text alone never establishes that the member's permissions changed.
- `outputReportTypes` lists the events that `authorityFence` ignores because they cannot change
  access.
- Elapsed time is measured on the caller's monotonic clock, and an earlier caller deadline is
  kept when an operation limit applies.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/authz/checks
nice -n 10 npx vitest run libs/authz/checks/test
```
