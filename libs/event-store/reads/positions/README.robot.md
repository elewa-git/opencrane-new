# Single event reads

[Single event reads](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/event-store-reads-positions/at` | [src/read-event-at.ts](src/read-event-at.ts) |
| `@opencrane/event-store-reads-positions/first` | [src/read-first-event.ts](src/read-first-event.ts) |

## Contract

- `readEventAt` returns only the requested event and keeps the caller's deadline.
- `readFirstEvent` shares a saved creation position between callers and does not keep a
  mismatched one.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/event-store/reads/positions
nice -n 10 npx vitest run libs/event-store/reads/positions/test
```
