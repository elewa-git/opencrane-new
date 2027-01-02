# Audit outcomes

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Audit history](../README.md) › Audit outcomes

**Understanding how recorded work ended**

An event records an intent or result → **Saved evidence is read as an audit outcome** → The outcome is used in history or membership progress

A reader can tell a confirmed free call from one whose cost is still unknown. This prevents a
temporary zero from being read as a final charge.

## Where it fits

The audit history uses these functions to describe maintenance and other outcomes. Membership
progress also uses the library.

### Business logic

```mermaid
flowchart TD
  decision{"Is the call outcome known?"} -->|Yes| accepted["Show the reported settlement"]
  decision -->|No| other["Omit the temporary zero"]
```

- A pending maintenance intent is replaced only by the observed result for the same night
- Shared scopes stay out of the personal audit view without blocking later events

[Outcome source](src/README.md) · [Maintenance outcome tests](test/README.md) · [Technical guide](README.robot.md)
