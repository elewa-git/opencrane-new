# Tool offer models

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool offers for a chat turn](../../README.md) › [Tool offers for chat](../README.md) › Tool offer models

This folder describes what is needed to offer tools for a turn. It contains no rules.

## Main files

- [memory-tool.model.ts](memory-tool.model.ts) — The fixed Memory operations a turn can offer
- [private-memory-request.model.ts](private-memory-request.model.ts) — A private Memory turn
  and its caller
- [turn-tool-request.model.ts](turn-tool-request.model.ts) — The member, assistant and checks
  used to choose tools
- [account-consent.model.ts](account-consent.model.ts) names the reason shown when the account owner has
  not allowed the assistant.

[Tool offer contract](../../README.robot.md#tool-offers)
