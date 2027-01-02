# Provider connection checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model Provider Operations](../README.md) › Provider connection checks

**Checking a model provider before a silo relies on it**

An administrator asks to test a provider → **Authorise the check and record its single attempt** → The saved result shows whether the provider replied

Administrators need to know whether a provider connection works before members depend on it. A
paid test can cost money, so a retry returns the saved receipt instead of sending the check
again.

## Where it fits

The provider routes in Server use this package when an administrator requests a check, and a
repeated request gets the earlier receipt back. The gateway command handling in Models uses the
route checks to decide whether a key can be released for the approved request.

### Business logic

```mermaid
flowchart TD
  decision{"Is this a paid test?"} -->|Yes| accepted["Require an unsettled permit"]
  decision -->|No| other["Reject any permit supplied"]
```

- A paid test needs explicit spending consent and a budget permit, while a reachability check
  must not carry a permit.
- A check is refused if permission, provider credentials or the selected tariff have changed
  since it was requested.

[Verification source](src/README.md) · [Technical guide](README.robot.md)
