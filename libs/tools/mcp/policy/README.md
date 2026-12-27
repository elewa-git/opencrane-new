# Decide how a tool request may proceed

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [MCP tool decisions](../README.md) › Decide how a tool request may proceed

**Applying administrator and member choices to a tool request**

A tool request arrives with a signed turn → **The request is checked against saved policy and personal choice** → The caller refuses, seeks approval or continues

A member may want to approve a tool each time, while an administrator may block it for
everyone. Combining both choices prevents a personal setting from reopening a blocked tool.

## Where it fits

Model approval and decision code use this library to assess tool requests. The server's Memory
endpoint and Recall preparation also use its policy checks before continuing their own work.

### Business logic

```mermaid
flowchart TD
  decision{"Does either policy block the tool?"} -->|Yes| accepted["Refuse the request"]
  decision -->|No| other["Apply the remaining checks"]
```

- An administrator's Block takes priority over a member's Ask choice.
- Unpriced and paid tool calls are refused.

[Tool policy source](src/README.md) · [Personal tool choice tests](test/README.md) · [Technical guide](README.robot.md)
