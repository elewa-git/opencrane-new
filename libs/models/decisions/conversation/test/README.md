# Catch-up and deadline tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model decision support](../../README.md) › [Conversation evidence for decisions](../README.md) › Catch-up and deadline tests

These tests address the risk of using partial history, repeating background reads or losing a
time limit when clocks differ.

## Main files

- [decision-conversation-catchup.test.ts](decision-conversation-catchup.test.ts) — Check shared
  catch-up, the captured history limit and the background time limit
- [decision-conversation-clock.test.ts](decision-conversation-clock.test.ts) — Check that the
  database time limit holds when clocks have different origins

[Verification](../README.robot.md#verification)
