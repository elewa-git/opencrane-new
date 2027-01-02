# Profile reviews and account lists

[Profile reviews and account lists](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-profiles-admin` | [src/admin-profile.ts](src/admin-profile.ts) |
| `@opencrane/tools-accounts-profiles-admin/disable` | [src/connection-admin-disable-change-read.ts](src/connection-admin-disable-change-read.ts) |
| `@opencrane/tools-accounts-profiles-admin/list` | [src/profile-list.ts](src/profile-list.ts) |

## Contract

- `readAdminConnectionProfile` checks administrator access even after a failed history read,
  which keeps private details out of errors.
- `readAdminDisableChange` requires exactly one matching disable in a valid control history and
  reads it without retrying the change.
- Callers of `loadPersonalProfileMetadata` must check current access after loading.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/profiles/admin
```
