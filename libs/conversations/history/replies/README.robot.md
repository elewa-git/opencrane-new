# Turn history and replies

[Turn history and replies](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-history-replies/initial` | [src/initial-reply.ts](src/initial-reply.ts) |
| `@opencrane/conversations-history-replies/initial/types` | [src/initial-reply.types.ts](src/initial-reply.types.ts) |
| `@opencrane/conversations-history-replies/private` | [src/private-reply.ts](src/private-reply.ts) |
| `@opencrane/conversations-history-replies/private/types` | [src/private-reply.types.ts](src/private-reply.types.ts) |
| `@opencrane/conversations-history-replies/turn-context` | [src/turn-context.ts](src/turn-context.ts) |

## Contract

- `renderInitialInput` keeps saved facts and permitted history separate from the new message.
- `initialReply` checks the complete turn and the reply, counting bytes after the text is
  escaped for transport.
- Turn context checks for a close before loading history and again before credentials are
  issued.
- Private reply checks require the connection to have seen the turn start on the same computer
  generation.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/history/replies
```
