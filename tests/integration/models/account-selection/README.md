# Personal account selection tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Personal account selection tests

**Checking which personal account and tool catalogue a model decision may use**

A developer changes account choice or catalogue renewal → **These tests exercise the change across package boundaries** → The developer reviews any mismatch before merging

People need their tools to use the account they chose. A mistake here could select another
account or rely on permission that has expired.

## Where it fits

Developers run this package when they change personal account selection or catalogue renewal.
The results show which expected behaviour no longer holds.

### Business logic

```mermaid
flowchart TD
  decision{"Has the requester chosen a verified personal account?"} -->|Yes| accepted["Check its current scopes and expiry"]
  decision -->|No| other["Do not select an account"]
```

- Only a verified personal OAuth account that the requester explicitly chose may be selected
- A wider set of reviewed tool scopes requires fresh consent
- Each requester keeps a separate choice on the same server

[Account choice and catalogue renewal](test/README.md) · [Technical guide](README.robot.md)
