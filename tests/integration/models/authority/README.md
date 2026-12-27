# Model authority checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Model authority checks

**Deciding whether a person or team may use a model at this moment**

Membership and access changes are recorded → **These tests change authority around a model decision** → A developer reviews any decision that used outdated access

Access can be withdrawn while a request is being decided. A missed change could let a removed
member keep using models or spend a group's money.

## Where it fits

No production caller is recorded. A developer runs these checks after changing authority reads
or decision timing, and uses the results to find where stale access slips through.

### Business logic

```mermaid
flowchart TD
  decision{"Does the change affect this decision's authority?"} -->|Yes| accepted["Refuse the decision"]
  decision -->|No| other["Continue checking"]
```

- A decision depends only on the authority records that apply to it
- A group cannot pay for someone removed from the silo, even if IAM still permits membership

[Authority under change](test/README.md) · [Technical guide](README.robot.md)
