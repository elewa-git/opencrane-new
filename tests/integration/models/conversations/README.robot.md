# Conversation history and shared access tests

[Conversation history and shared access tests](README.md)

## Contract

- The event log is authoritative and the conversation feed can be rebuilt from it.
- Older metadata tables need offline replay to restore activity and closing evidence before
  use.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/conversations
nice -n 10 npx vitest run tests/integration/models/conversations/test
```
