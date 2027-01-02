# Private command contracts

[Private command contracts](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-commands/child-start` | [src/decision-child-start.ts](src/decision-child-start.ts) |
| `@opencrane/models-decisions-commands/types` | [src/decision-operations.types.ts](src/decision-operations.types.ts) |

## Contract

- `childStartRoute` takes the identity and generation of a child start from the signed computer
  pass.
- `BudgetCommandAuthority` covers membership, administrator access and the original writer
  session. The session check must not extend the caller's access deadline.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/commands
```
