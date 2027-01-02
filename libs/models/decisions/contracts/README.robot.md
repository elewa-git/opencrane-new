# Decision service interfaces

[Decision service interfaces](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-contracts` | [src/decision-listener.types.ts](src/decision-listener.types.ts) |

## Contract

- This package exports types only and starts no server. `DecisionListener` and `ToolListener`
  describe handles that an app supplies.
- `ToolPermitIssuer` lets Approver bind and issue a permit without the operation that sends a
  call. The narrow `McpPermitOperations` contract belongs to the existing tool dispatch
  package.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/contracts
```
