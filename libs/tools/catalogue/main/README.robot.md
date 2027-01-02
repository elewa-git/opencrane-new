# Tool registration and catalogue checks

[Tool registration and catalogue checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-catalogue/monitor` | [src/mcp-catalogue-watch.ts](src/mcp-catalogue-watch.ts) |
| `@opencrane/tools-catalogue/registration` | [src/registration.ts](src/registration.ts) |

## Contract

- `mcpCatalogueWatch` avoids overlapping checks, cancels a check that exceeds its time limit
  and schedules the next one before the current catalogue expires. The gateway app owns the
  live process.
- Saved inspections leave out private network and failure details.
- `discoveryStatus` considers refusals as well as successful replies. A rejected startup
  contract stays closed even after a later discovery reply.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/catalogue/main
```
