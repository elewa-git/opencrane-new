# Provider Registry and Authorisation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model Provider Operations](../README.md) › Provider Registry and Authorisation

**Checking and saving changes to a model connection**

Submit a change to a connection → **Check permission, the reviewed version and any price needed** → Save the change or explain the refusal

Two administrators may work on the same connection, or one may act on an out-of-date page.
These checks stop an old view from overwriting a newer change. They also give a clear reason
when a model cannot be chosen.

## Where it fits

Administrators ask when they change a connection or review access to it. Other parts of
OpenCrane ask when they need to know whether a member may use a model. The answer confirms what
was saved, shows the current status or explains what to fix.

### Business logic

```mermaid
flowchart TD
  decision{"Is the person allowed, and is their view up to date?"} -->|Yes| accepted["Save the change or return the earlier result"]
  decision -->|No| other["Refuse and explain what needs attention"]
```

- The person must still be allowed to make the change, and the connection must not have changed
  since they reviewed it.
- Repeating the same request returns the original result instead of saving the change again.

[Registry core module](src/README.md) · [Technical guide](README.robot.md)
