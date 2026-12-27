# Private chat access

[Private chat access](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-sessions-access/private` | [src/private-session.ts](src/private-session.ts) |
| `@opencrane/conversations-sessions-access/public-id` | [src/public-id.ts](src/public-id.ts) |
| `@opencrane/conversations-sessions-access/authentication` | [src/session-auth.ts](src/session-auth.ts) |

## Contract

- `writePrivateSession` returns a check that the caller can repeat just before saving a
  command.
- `sharedAssistantRead` shares assistant checks only within one member's list request.
- `validChatSession` requires a current session for the same organisation and silo.
- Checks on a saved creation record use the caller's deadline.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/sessions/access
```
