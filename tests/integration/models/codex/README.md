# Codex requests and tool calls

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Codex requests and tool calls

**Carrying a Codex tool call through approval and returning its result to the model**

Codex produces a model request or tool call → **These tests compare captured messages with gateway admission and follow-up handling** → Developers investigate any mismatch in format, identity or recorded decision

Codex and the gateway must agree on both the message and the turn it belongs to. A mismatch
could block useful work or attach a tool call to the wrong conversation.

## Where it fits

The test runner executes these scenarios when a developer changes Codex support or request
validation. Their results show where captured messages and gateway expectations differ.

### Business logic

- A tool call must belong to the thread, turn, conversation and computer named by its signed
  token.
- Refusing an invalid tool message records the refusal without holding money.

[Codex compatibility tests](test/README.md) · [Technical guide](README.robot.md)
