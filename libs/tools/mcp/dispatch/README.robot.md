# Tool dispatch permits and records

[Tool dispatch permits and records](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-mcp-dispatch/request` | [src/mcp-dispatch-request.ts](src/mcp-dispatch-request.ts) |
| `@opencrane/tools-mcp-dispatch/types` | [src/mcp-dispatch.types.ts](src/mcp-dispatch.types.ts) |
| `@opencrane/tools-mcp-dispatch/records` | [src/tool-dispatch.ts](src/tool-dispatch.ts) |

## Contract

- `requireNewStart` accepts only a fresh append as authority to send. Recovery after a lost
  reply confirms a past write only.
- The permit is spent before the body arrives, and the uploaded bytes must match it. An
  unfinished upload still uses the permit.
- This package does not send the request. The caller must recheck the exact call and current
  access inside the writer queue before sending.
- `McpPermitOperations` in [src/mcp-dispatch.types.ts](src/mcp-dispatch.types.ts) gives Approver a
  narrow set of permit operations. `bindPolicy` selects the route and personal account for the final
  check, `setPermit` attaches a single-use permit to an allowed response only, and `acknowledged`
  returns the latest publication confirmed by the gateway or `null`. Agent Gateway alone sends the
  call.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/mcp/dispatch
```
