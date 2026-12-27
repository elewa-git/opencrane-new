# Member and group access

[Member and group access](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/people-access/initial-joins` | [src/initial-joins.ts](src/initial-joins.ts) |
| `@opencrane/people-access/member-authority` | [src/member-authority.ts](src/member-authority.ts) |
| `@opencrane/people-access/member-permissions` | [src/member-authority.types.ts](src/member-authority.types.ts) |
| `@opencrane/people-access/paying-group` | [src/paying-group.ts](src/paying-group.ts) |
| `@opencrane/people-access/shared-admission` | [src/shared-admission-access.ts](src/shared-admission-access.ts) |

## Contract

- `AuthorityApplying` tells callers to wait for a saved change to be applied, while
  `PayingGroupRefused` reports missing membership or spending authority.
- `unavailableMemberCheck` treats a failed permission service as an outage, so callers should
  not report it as a refused member.
- `sharedAdmissionAccess` reads shared access before the short authority check, then reads only
  later changes within the caller's deadline.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/people/access
```
