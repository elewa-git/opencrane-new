# Saving chat commands

[Saving chat commands](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-writes` | [src/commands.ts](src/commands.ts) |

## Contract

- `chatCommand` and `chatHistory` are public entry points, and `ChatConflict` represents a
  refused changed retry or a command that no longer fits the conversation.
- A saved command is returned only after the signed-in sender, silo and conversation match.
- Group snapshots and participants are compared regardless of order.
- The structured log identifies the chat operation and leaves out the message. The library also
  records when the store could not confirm a command's event.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/writes
```
