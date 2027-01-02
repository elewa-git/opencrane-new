# Tool dispatch permits and records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [MCP tool decisions](../README.md) › Tool dispatch permits and records

**Sending an approved tool request once and recording what happened**

Approver allows a tool request → **Check the permit and record a new start** → The caller sends the request and records the observation

A tool call may change something outside the conversation, so sending it twice could repeat
that change. Recording the start before sending gives the caller a clear point at which to stop
a duplicate.

## Where it fits

[MCP sending](../sender/README.md) uses this package to check a permit and record the start of a call. A
fresh start lets it continue to sending, and the later observation is matched to the original
decision.

### Business logic

```mermaid
flowchart TD
  decision{"Was a new start recorded for this call?"} -->|Yes| accepted["The caller may continue to sending"]
  decision -->|No| other["The caller must not send the request again"]
```

- Each permit covers one exact request and can be used once.
- Callers of personal tools must not supply credentials or a profile choice.

[Dispatch checks and records](src/README.md) · [Technical guide](README.robot.md)
