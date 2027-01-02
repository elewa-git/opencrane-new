# Personal tool choices

[Personal tool choices](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-tools-permissions` | [src/tool-permissions.ts](src/tool-permissions.ts) |

## Contract

- `personalToolPermissions` discards its read table before replaying the permission log.
- `readPersonalToolPermissions` lists choices for one member and one selected tool server. The
  list describes saved choices and grants no permission by itself.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/tools/permissions
```
