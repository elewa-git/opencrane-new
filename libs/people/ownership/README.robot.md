# Ownership changes

[Ownership changes](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/people-ownership` | [src/commands.ts](src/commands.ts) |
| `@opencrane/people-ownership/confirmation` | [src/ownership-confirmation.ts](src/ownership-confirmation.ts) |
| `@opencrane/people-ownership/state` | [src/ownership.ts](src/ownership.ts) |
| `@opencrane/people-ownership/access` | [src/ownership-access.procedure-step.ts](src/ownership-access.procedure-step.ts) |
| `@opencrane/people-ownership/request` | [src/ownership-request.schema.ts](src/ownership-request.schema.ts) |

## Contract

- `ownershipState` rebuilds ownership from member events, with appointments and owner changes
  kept in one stream per silo.
- A retry is recovered only when the original request, actor and expected position match.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/people/ownership
```
