# Routine access tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Access rule integration tests](../README.md) › Routine access tests

**Protecting existing routine ownership and access rules**

Membership and routine ownership events are recorded → **The suite checks access against history, receipts and permissions** → A maintainer uses the result to assess the change

A routine should stay under the control of its rightful owner. A stale permission could
otherwise let a former member keep managing it.

## Where it fits

Developers and CI run this suite when checking routine authorisation. Its assertions report
whether ownership, transfer and retirement rules are preserved.

### Business logic

```mermaid
flowchart TD
  decision{"Does saved history show active membership?"} -->|Yes| accepted["Continue with ownership and receipt checks"]
  decision -->|No| other["Refuse access"]
```

- Owners can manage a routine, while current silo admins see metadata only
- Access needs saved active membership even when older permissions still allow it

[Routine ownership and guard checks](test/README.md) · [Technical guide](README.robot.md)
