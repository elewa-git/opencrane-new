# Memory revision keys

[Memory revision keys](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-memory-key-custody/erasure` | [src/memory-erasure.ts](src/memory-erasure.ts) |
| `@opencrane/projections-memory-key-custody` | [src/memory-keys.ts](src/memory-keys.ts) |

## Contract

- `memoryKeys` binds each key to its silo, scope, owner, fact and revision, and rejects a
  mismatched scope.
- `MemoryKeyStatus` separates a forgotten revision from a missing key or a storage failure. A
  request for a revision with no key file is refused.
- `memoryErasureHistory` finds dependent copies from saved metadata and never reads text or
  revision keys.
- Callers check the proposed size with `memoryStoragePlaceholder` before creating a key, then
  replace its empty fields with the encrypted value before appending the event.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/memory/key-custody
nice -n 10 npx vitest run libs/projections/memory/key-custody/test
```
