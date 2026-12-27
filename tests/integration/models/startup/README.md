# Managed model call startup tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Managed model call startup tests

**Preparing a managed model call from connection checks through to its first send**

A managed connection and model are selected for a turn → **These tests exercise history loading, admission and gateway preparation** → A developer reviews whether calls start with the right connection and budget state

Startup joins provider history, model choice and spending checks before anything is sent. A
mistake here could hold money for a call that cannot proceed or tie it to another connection.

## Where it fits

Vitest runs these files when a developer checks changes to managed startup. The outcome points
to the boundary that needs attention, such as history preparation, admission or database
separation.

### Business logic

```mermaid
flowchart TD
  decision{"Is managed routing on with bound claims?"} -->|Yes| accepted["Continue to admission checks"]
  decision -->|No| other["Refuse the managed route"]
```

- A refused managed call holds no money and sends nothing
- Each concurrent call stays tied to its own connection

[Managed startup boundaries](test/README.md) · [Technical guide](README.robot.md)
