# Event dispatcher

[Event dispatcher](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/handlers-dispatcher` | [src/dispatcher.ts](src/dispatcher.ts) |
| `@opencrane/handlers-dispatcher/testing/upgrade-scan` | [src/upgrade-scan.ts](src/upgrade-scan.ts) |
| `@opencrane/handlers-dispatcher/upgrade` | [src/upgrade.ts](src/upgrade.ts) |

## Contract

- `prepareDispatcher` must be called while holding the handler-dispatcher database lock and
  before event writers start.
- `provisionDispatcher` is for setup only because running dispatchers cannot manage consumers.
- `upgradeHandlers` saves scan progress with each batch of jobs and publishes the new manifest
  only after the scan finishes.
- An interrupted scan resumes only if both manifests and the target still match.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/handlers/dispatcher
nice -n 10 npx vitest run libs/handlers/dispatcher/test
```
