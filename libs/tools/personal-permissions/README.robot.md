# Apply a member's tool choices

[Apply a member's tool choices](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-personal-permissions` | [src/tool-permissions.ts](src/tool-permissions.ts) |

## Contract

- `readPersonalToolChoice` reads the private permission stream for one member, server and tool.
  It uses the log because the read table may be behind.
- `personalToolPolicy` respects existing refusals. `approvalPersonalChoice` finds the published
  tool named in the approval request and checks whether the requester may allow future calls.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/personal-permissions
```
