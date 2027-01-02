# Closing a conversation

[Closing a conversation](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-closure` | [src/close.ts](src/close.ts) |
| `@opencrane/conversations-closure/history` | [src/closure-history.ts](src/closure-history.ts) |
| `@opencrane/conversations-closure/history/types` | [src/closure-history.types.ts](src/closure-history.types.ts) |
| `@opencrane/conversations-closure/group-access` | [src/group-close-access.ts](src/group-close-access.ts) |

## Contract

- `canAdminCloseGroup` informs whether closure is offered and gives no access to messages.
- `turnData` reads only the turn id when an ending or private exit shares no other fields.
- `privateExits` accepts an exit only from the bridge and the computer that started the turn.
- `conversationSequence` excludes membership events when finding the position for a chat
  append.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/closure
```
