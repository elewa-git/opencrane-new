# Choosing a tool account

[Choosing a tool account](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-credentials-choice` | [src/connection-selection.ts](src/connection-selection.ts) |
| `@opencrane/tools-credentials-choice/types` | [src/connection-selection.types.ts](src/connection-selection.types.ts) |

## Contract

- `readConnectionSelection` reports availability and `changeConnectionSelection` changes the
  saved choice. Neither one runs a tool.
- `requirePersonalConnectionAccess` checks the tool grant even when the member has no saved
  account.
- A renewable OAuth account still needs a fresh token before a turn can use it. A saved key may
  still need identity verification.
- `connectionPositions` watches only the streams that granted access, so a revocation can
  cancel a pending key check even if the grant has since returned.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/choice
```
