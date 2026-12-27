# Visible Conversation History

[Visible Conversation History](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-history-public/display` | [src/display.ts](src/display.ts) |
| `@opencrane/conversations-history-public/list-summary` | [src/list-summary.ts](src/list-summary.ts) |
| `@opencrane/conversations-history-public` | [src/rows.ts](src/rows.ts) |
| `@opencrane/conversations-history-public/types` | [src/rows.types.ts](src/rows.types.ts) |

## Contract

- Server must check access before returning rows from this package.
- `historyQuery` accepts one way of paging at a time so the starting position is clear.
- `loadHistory` reads Computer status with the creation record even when the page starts after
  the first message.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/history/public
```
