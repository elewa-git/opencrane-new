# People group projection

[People group projection](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-people-groups/rebuild` | [src/group-rebuild.ts](src/group-rebuild.ts) |
| `@opencrane/projections-people-groups` | [src/groups.ts](src/groups.ts) |

## Contract

- `groups` and `replayGroups` use the same event handlers so empty separate tables can be
  replayed for comparison without changing live views, and `rebuildGroupProjection` commits the
  table switch and checkpoint update together.
- `readGroups` returns current members with each membership source in a stable order, owned
  assistants and the resources granted to the group in the requested silo.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/people/groups
```
