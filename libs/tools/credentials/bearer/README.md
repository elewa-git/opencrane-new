# Personal key connections

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool credentials](../README.md) › Personal key connections

**Connecting a member's own account to a tool with a key**

A member submits a key for a published tool → **The key is staged, access is checked and a reference is recorded** → Later selection checks can find the saved connection

A member may lose access while their key is being checked. Checking again before the save stops
an outdated approval from creating a new connection record.

## Where it fits

The Approver personal key flow and the Server routes for disabling or revoking a profile use
this package. They receive the outcome of the requested connection change and use it to
complete the member's request.

### Business logic

```mermaid
flowchart TD
  decision{"Does the member still have access?"} -->|Yes| accepted["Record the key reference"]
  decision -->|No| other["Leave the reference unrecorded"]
```

- A key reference is recorded only while the member still has access
- Invalidating a connection keeps the stored material until cleanup can prove deletion is safe

[Personal connection changes](src/README.md) · [Technical guide](README.robot.md)
