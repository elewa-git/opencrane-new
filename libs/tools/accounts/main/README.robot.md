# Tool account contracts and turn preparation

[Tool account contracts and turn preparation](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts/options` | [src/options.types.ts](src/options.types.ts) |
| `@opencrane/tools-accounts/prepare-oauth-tool-servers` | [src/prepare-oauth-tool-servers.ts](src/prepare-oauth-tool-servers.ts) |

## Contract

- `prepareOAuthToolServers` handles preparation, while the options module defines shared types
  such as `ConnectionServices` and `PersonalOAuthOptions`.
- `ConnectionScanCounts` counts every candidate, including copies owned by other silos, but
  counts only removals the credential store confirmed.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/main
```
