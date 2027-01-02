# Tool credential maintenance

[Tool credential maintenance](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-accounts-maintenance/cleanup` | [src/connection-cleanup.ts](src/connection-cleanup.ts) |
| `@opencrane/tools-accounts-maintenance/testing/reconciliation` | [src/connection-reconciliation.ts](src/connection-reconciliation.ts) |
| `@opencrane/tools-accounts-maintenance/scan` | [src/connection-scan.ts](src/connection-scan.ts) |

## Contract

- `connectionCleanupHandler` cleans saved replacements in live workers. Event replay only
  rebuilds the connection projection.
- `scanConnections` works serially, stops on the first uncertain result and lets the current
  page finish before shutdown.
- Revoked OAuth credentials pass to the worker that can contact the provider.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/accounts/maintenance
```
