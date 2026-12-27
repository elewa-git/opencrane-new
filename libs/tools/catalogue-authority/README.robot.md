# Read the current tool catalogue state

[Read the current tool catalogue state](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-catalogue-authority` | [src/catalogue-authority.ts](src/catalogue-authority.ts) |

## Contract

- `prepareCatalogueHistory` and `readCatalogueState` are the public functions. The source
  builds on JetStream access, event summary reads and catalogue renewal checks.
- Callers must apply their own policy checks and carry out any later tool use.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/catalogue-authority
```
