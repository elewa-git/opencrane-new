# Memory access checks

[Memory access checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-memory/loaded` | [src/loaded-memory.ts](src/loaded-memory.ts) |
| `@opencrane/models-decisions-memory/context` | [src/memory-context.ts](src/memory-context.ts) |
| `@opencrane/models-decisions-memory/preparation` | [src/memory-preparation.ts](src/memory-preparation.ts) |
| `@opencrane/models-decisions-memory/request` | [src/memory-prepare-request.ts](src/memory-prepare-request.ts) |

## Contract

- `prepareMemoryContext` checks both saved and current permissions for the signed caller. Saved
  grants must exist at the captured position even if the permission service still allows
  access.
- `prepareMemoryReceipts` reuses applied receipt facts without caching a permission decision. A
  Remember policy lasts until it expires or a permission changes, and an expired policy cannot
  confirm a write.
- `prepareMemoryDecision` requests a signed preparation from Gateway for one operation, generation
  and turn. It loads matching reads after Gateway returns the checked preparation. Preparing a
  request does not give permission to send it. The
  [claim and service types](src/memory-prepare-request.types.ts) are local to this package.
- `memoryAccessStarted` chooses when the access check starts. It uses the event-store clock after
  required history or preparation and otherwise keeps the original start. It never requests a
  signature.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/memory
```
