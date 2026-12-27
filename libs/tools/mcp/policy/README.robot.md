# Decide how a tool request may proceed

[Decide how a tool request may proceed](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-mcp-policy` | [src/mcp.ts](src/mcp.ts) |

## Contract

- `parseMemoryRequest` checks a Memory operation or discovery request and binds the original
  body to its digest.
- `memoryReadPermission` checks permission locally. Discovery uses the Recall permission
  without selecting any facts.
- The library returns policy results. Callers remain responsible for collecting approval and
  running the tool.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/mcp/policy
nice -n 10 npx vitest run libs/tools/mcp/policy/test
```
