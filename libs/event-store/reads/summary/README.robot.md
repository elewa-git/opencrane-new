# History summaries

[History summaries](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/event-store-reads-summary/positions` | [src/snapshot-positions.ts](src/snapshot-positions.ts) |
| `@opencrane/event-store-reads-summary` | [src/stream-summary.ts](src/stream-summary.ts) |

## Contract

- `readStreamSummary` leaves the summary unchanged when a row fails its check. Cached summaries
  are limited by count and total size.
- `peekStreamSummary` inspects a prefix that has already reached the requested position and
  starts no further read.
- `snapshotPositions` checks several subjects at one position in the log.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/event-store/reads/summary
nice -n 10 npx vitest run libs/event-store/reads/summary/test
```
