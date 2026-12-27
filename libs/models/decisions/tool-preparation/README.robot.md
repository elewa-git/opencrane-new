# Prepare personal tool access

[Prepare personal tool access](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-tool-preparation` | [src/tool-authority.ts](src/tool-authority.ts) |

## Contract

- `personalToolAccess` and `toolAccessWithinDeadline` prepare facts for one dispatch. The
  result never grants permission to send.
- Callers must still run the live checks at each send boundary.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/tool-preparation
```
