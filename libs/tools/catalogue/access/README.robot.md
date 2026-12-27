# Tool access and member choices

[Tool access and member choices](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-catalogue-access/access-changes` | [src/access-changes.ts](src/access-changes.ts) |
| `@opencrane/tools-catalogue-access/access-reads` | [src/access-reads.ts](src/access-reads.ts) |
| `@opencrane/tools-catalogue-access/integration-facts` | [src/facts.ts](src/facts.ts) |
| `@opencrane/tools-catalogue-access/tool-permissions` | [src/tool-permissions.ts](src/tool-permissions.ts) |

## Contract

- Access changes use one conditional append and recheck authority before accepting the result.
  A saved result is returned only for the same principal, target and change.
- `loadToolAccess` reports current content only after all three projections have caught up. It
  withholds the total when the available grants do not cover the full audience.
- `setPersonalToolChoice` rechecks permission and the policy for Allow immediately before the
  append.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/catalogue/access
```
