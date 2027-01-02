# Personal tool accounts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool accounts](../README.md) › Personal tool accounts

**Connecting and renewing a member's own tool account**

A member or chat turn needs a personal tool → **Find the sign-in method, missing account or renewal needed** → The member connects or the prepared turn continues

Members need to know whether a tool is waiting for an account or for their consent. A clear
reason lets them complete the right step and use the tool in chat.

## Where it fits

The server's personal needs route asks which accounts are missing. It receives the affected
tools with a reason for each, which can guide the member to connect an account or give consent.

### Business logic

```mermaid
flowchart TD
  decision{"Does the app have a working sign-in method?"} -->|Yes| accepted["Connection or consent can be offered"]
  decision -->|No| other["No connection prompt is offered"]
```

- Show a missing account only when the same turn would otherwise offer its tool.
- Renew a selected account only during trusted turn preparation, never during a status read or
  event replay.

[Personal account flow](src/README.md) · [Technical guide](README.robot.md)
