# Audit links

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Audit history](../README.md) › Audit links

**Connecting related activity in the audit history**

The audit history receives a saved event → **Checked identifiers become safe links and references** → The history connects related entries

An investigator can move from an outcome to the work that led to it. A malformed or mismatched
reference is left out, so it cannot point them to unrelated activity.

## Where it fits

The audit history calls this library while preparing entries. It receives checked metadata and
references that it uses to join related records.

### Business logic

```mermaid
flowchart TD
  decision{"Does the saved parent match the task and Computer?"} -->|Yes| accepted["Show the outcome with its links"]
  decision -->|No| other["Show the outcome without links"]
```

- An unverified actor is left out of the people and agent search index
- Private tasks are not attached to unrelated evidence
- A missing outcome is distinct from a dispatch that never started

[Link source](src/README.md) · [Technical guide](README.robot.md)
