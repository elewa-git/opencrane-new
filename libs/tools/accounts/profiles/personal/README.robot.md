# A member's own account records

[A member's own account records](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-profiles-personal/change` | [src/connection-change-read.ts](src/connection-change-read.ts) |
| `@opencrane/tools-accounts-profiles-personal/profile` | [src/connection-profile-read.ts](src/connection-profile-read.ts) |
| `@opencrane/tools-accounts-profiles-personal/selection` | [src/connection-selection-change-read.ts](src/connection-selection-change-read.ts) |

## Contract

- `readOwnConnectionChange` checks the saved action against the profile immediately before the
  change and makes no claim about current usability.
- `readOwnConnectionProfile` checks server availability without using the credential, and saved
  material does not prove an upstream identity.
- `readOwnSelectionChange` checks selection history in order and refuses a repeated change
  reference.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/profiles/personal
```
