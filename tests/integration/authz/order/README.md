# Permission ordering tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Access rule integration tests](../README.md) › Permission ordering tests

**Keeping access correct when events arrive late or out of order**

Membership, role or conversation events are recorded → **The suite compares permission results across delivery order and replay** → A maintainer uses the result to assess the change

Late delivery should never change who is entitled to access. If ordering failed, someone
removed from a conversation could regain access when an older event arrived.

## Where it fits

Developers and CI run this suite against the authorisation library. Its assertions report
whether permissions and receipts match the recorded order.

### Business logic

```mermaid
flowchart TD
  decision{"Is the grant valid and on the right stream?"} -->|Yes| accepted["Apply it and save a receipt"]
  decision -->|No| other["Reject it without a receipt"]
```

- A delayed creation keeps its place before a later removal
- A saved receipt is final for the permission it records

[Order and receipt checks](test/README.md) · [Technical guide](README.robot.md)
