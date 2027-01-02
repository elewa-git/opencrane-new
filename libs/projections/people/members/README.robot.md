# Member and inventory projections

[Member and inventory projections](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-people-members` | [src/members.ts](src/members.ts) |
| `@opencrane/projections-people-members/inventory` | [src/inventory-inputs.ts](src/inventory-inputs.ts) |
| `@opencrane/projections-people-members/inventory-categories` | [src/models/inventory-categories.model.ts](src/models/inventory-categories.model.ts) |

## Contract

- The link index and its replay checkpoint are prepared before processing members, and lookups
  for direct and inherited histories read one extra row to detect overflow.
- Inventory indexing distinguishes conversation history links from latest stream positions,
  indexes each saved change once per subject and maps links back to stream names for full
  history lookup.
- Member replay continues projecting later member records and rebuilding inventory after a
  refused desktop view lacking an assistant id.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/people/members
nice -n 10 npx vitest run libs/projections/people/members/test
```
