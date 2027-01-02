# Apply a member's tool choices

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Apply a member's tool choices

**Deciding how a member's assistant may use a tool**

The administrator sets limits and the member chooses a setting → **Read the latest choice and apply it within those limits** → The caller uses the resulting policy for the tool

Members need a block to take effect straight away. If only a delayed copy were read, an
assistant could keep using a tool the member had just turned off.

## Where it fits

Model decisions, approval handling, the tool catalogue and tool offers all use this package.
They get the member's choice or the resulting policy and use it when handling that tool.

### Business logic

```mermaid
flowchart TD
  decision{"May the requester allow future calls?"} -->|Yes| accepted["Later calls can run without another prompt"]
  decision -->|No| other["Later calls still need a prompt"]
```

- Apply the member's tool choice within the administrator's limits.
- A held call still needs its own single-use approval.

[Permission rules](src/README.md) · [Technical guide](README.robot.md)
