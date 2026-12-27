# Projection table rebuilds

[Projection table rebuilds](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-rebuild/members` | [src/member-rebuild.ts](src/member-rebuild.ts) |
| `@opencrane/projections-rebuild/tool-register` | [src/tool-register-rebuild.ts](src/tool-register-rebuild.ts) |
| `@opencrane/projections-rebuild/computers` | [src/computer-rebuild.ts](src/computer-rebuild.ts) |

## Contract

- Exposes `rebuildMemberProjection`, `rebuildMcpCatalogueProjection` and
  `rebuildComputersProjection`, leaving reactions and Kubernetes unloaded during computer
  rebuilds.
- Advisory lock waits are bounded, switches preserve reader grants across concurrent lookups
  and an interrupted initial member replay requires a complete inventory rebuild.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/rebuild
nice -n 10 npx vitest run libs/projections/rebuild/test
```
