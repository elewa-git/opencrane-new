# Memory records

[Memory records](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/events-memory-records` | [src/memory.ts](src/memory.ts) |

## Contract

- `memoryWrittenDataSchema` checks the current payload before saving, while
  `memoryWrittenEventSchema` also supports reading records from before versioning.
- `memoryWrittenIdentity` takes revision fields from the payload, and the envelope supplies the
  silo.
- The nightly cap is expressed in non-negative integer cents.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/events/memory/records
nice -n 10 npx vitest run libs/events/memory/records/test
```
