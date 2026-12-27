# Parsing and registry checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Event registry tests](../../README.md) › [Event contract tests](../README.md) › Parsing and registry checks

These tests address the risk that the assembled registry drifts from the domain definitions it
brings together.

## Main files

- [parse.test.ts](parse.test.ts) — Check that sample events are accepted or rejected through
  the assembled registry
- [registry.test.ts](registry.test.ts) — Check domain bindings, stream names and server
  identity rules

[Verification](../README.robot.md#verification)
