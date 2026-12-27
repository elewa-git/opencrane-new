# Conversation session settings

[Conversation session settings](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/events-conversations-session` | [src/session-configuration.ts](src/session-configuration.ts) |
| `@opencrane/events-conversations-session/types` | [src/session-configuration.types.ts](src/session-configuration.types.ts) |

## Contract

- `sessionConfiguration` returns the settings, and its callers must apply them before launching
  work.
- `SessionMemory` tells the Computer whether the current session may receive the member's
  Memory.
- Context and tools are independent parts of `SessionConfiguration`.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/events/conversations/session
nice -n 10 npx vitest run libs/events/conversations/session/test
```
