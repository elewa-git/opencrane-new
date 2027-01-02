# Tool and connection records

[Tool and connection records](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/events-tools-records` | [src/mcp-events.ts](src/mcp-events.ts) |

## Contract

- `mcpEvents` pairs each record with the validator that readers use on replay.
- The record types come from the connection, grant and tool event packages, so a change to a
  record's shape starts in the package that owns it.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/events/tools/records
```
