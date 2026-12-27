# Feed projection tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Conversation projections](../../README.md) › [Conversations feed projection](../README.md) › Feed projection tests

These tests show that internal records stay hidden, older chats can be rebuilt and a failed
save does not lose reply text.

## Main files

- [conversations.test.ts](conversations.test.ts) — Keep internal file records out of chat
- [legacy-conversation.test.ts](legacy-conversation.test.ts) — Rebuild older chats and their
  members
- [streaming.test.ts](streaming.test.ts) — Page through long chats and recover interrupted
  replies

[Verification](../README.robot.md#verification)
