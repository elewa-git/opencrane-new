# Tool register and publication status

[Tool register and publication status](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-tools-register` | [src/mcp-catalogue.ts](src/mcp-catalogue.ts) |
| `@opencrane/projections-tools-register/publication` | [src/publication-status.ts](src/publication-status.ts) |

## Contract

- `readPublication` reads one snapshot and stops waiting after ten seconds. Callers must handle
  an uncertain result.
- `replayMcpCatalogue` rebuilds into tables separate from those serving live catalogue
  requests.
- Publication evidence is saved once per stream position and omits private registration
  addresses.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/tools/register
nice -n 10 npx vitest run libs/projections/tools/register/test
```
