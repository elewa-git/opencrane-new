# Conversation reading and summaries

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model decision support](../../README.md) › [Conversation evidence for decisions](../README.md) › Conversation reading and summaries

Start with the conversation reader to see how indexed events are checked against the log before
a decision uses them.

## Main files

- [decision-conversation-catchup.ts](decision-conversation-catchup.ts) — Return complete
  history or start one shared background read
- [decision-conversation.ts](decision-conversation.ts) — Find and check the events needed for
  one turn decision
- [decision-summary.ts](decision-summary.ts) — Collect payer and approval evidence without chat
  text

[Verification](../README.robot.md#verification)
