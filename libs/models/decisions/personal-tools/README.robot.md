# Personal tool checks

[Personal tool checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-personal-tools` | [src/personal-tool-context.ts](src/personal-tool-context.ts) |

## Contract

- `preparePersonalCall` prepares account history before the short access check starts, and each
  history check has its own limit.
- `personalToolContext` reads no personal credential. Its result grants no permission to send,
  so the caller must still complete the final access and release checks.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/personal-tools
```
