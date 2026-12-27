# Conversation integration tests

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Conversation history and shared access tests](../README.md) › Conversation integration tests

Replay errors or crossed identities could misstate a conversation's history or audience.

## Main files

- [conversation-activity.test.ts](conversation-activity.test.ts) — Check message activity and
  first-close evidence through late reports and rebuilds
- [direct-mode.test.ts](direct-mode.test.ts) — Reject replay that would alter a direct
  conversation's audience or dispatch mode
- [participation.test.ts](participation.test.ts) — Compare joining, removal and return
  intervals, including rollback of an oversized addition
- [shared-assistant.test.ts](shared-assistant.test.ts) — Exercise member separation, group
  grant fencing and payer matching for shared assistants
- [shared-child-credentials.test.ts](shared-child-credentials.test.ts) — Check shared child
  pass renewal for model calls and refusal of MCP and memory

[Verification](../README.robot.md#verification)
