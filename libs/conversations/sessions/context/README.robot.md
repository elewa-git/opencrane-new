# Chat context

[Chat context](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-sessions-context` | [src/context.ts](src/context.ts) |
| `@opencrane/conversations-sessions-context/memory-admission` | [src/memory-admission.ts](src/memory-admission.ts) |

## Contract

- `personalContext` prepares the member's view using the shared chat context types.
- `memoryAdmission` explains which checks keep private memory disabled. The inventory records
  no runtime caller for it.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/sessions/context
```
