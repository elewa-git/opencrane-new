# Searchable memory facts

[Searchable memory facts](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-memory-facts` | [src/memory.ts](src/memory.ts) |
| `@opencrane/projections-memory-facts/revision` | [src/memory-revision.ts](src/memory-revision.ts) |
| `@opencrane/projections-memory-facts/search` | [src/memory-search.logic.ts](src/memory-search.logic.ts) |

## Contract

- `memoryProjection` resolves keys and validates Memory events before it opens a database
  transaction. Replay receives decryption access only, so it cannot create or delete a revision
  key.
- `memorySearchTerms` gives the index and the query the same words. Ordinary words support
  prefix matching, while hyphenated identifiers stay whole for exact matching.
- `shouldReplaceMemoryRevision` keeps the first write when revisions are equal, including its
  expiry and saved position.
- Links missing from an older projection can be recovered only by replay.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/memory/facts
nice -n 10 npx vitest run libs/projections/memory/facts/test
```

Recovery and refusal checks for older Memory events are covered in [Memory restore suite](../../../../tests/integration/memory/restore/README.robot.md).
