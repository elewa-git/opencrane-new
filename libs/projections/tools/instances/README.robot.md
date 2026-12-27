# Personal tool run status

[Personal tool run status](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-tools-instances` | [src/mcp-instances.ts](src/mcp-instances.ts) |

## Contract

- `applyMcpInstance` checks the run, identity and workload of each update against the original
  request.
- `McpInstancePhase` separates a confirmed stop from a report that could not tell whether the
  original Pod still exists.
- A failed state can come from a worker report or from a reader finding an expired start.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/tools/instances
```
