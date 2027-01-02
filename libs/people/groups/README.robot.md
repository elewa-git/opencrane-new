# Member groups

[Member groups](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/people-groups` | [src/groups.ts](src/groups.ts) |
| `@opencrane/people-groups/options` | [src/options.ts](src/options.ts) |

## Contract

- `groupCommand` records the acting member alongside the group change.
- `GroupOptions` extends the participation checks with a current member lookup through the
  feed.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/people/groups
```
