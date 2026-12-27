# Spending limit updates

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Spending limit updates

**Changing a budget spending limit**

Signed limit request arrives → **Verify admin authority and lease** → Return outcome to caller

Teams depend on spending limits to control usage costs. Skipping the live authority check or
writer lease could let a removed administrator raise a cap or overwrite a competing update.

## Where it fits

The Models gateway command handler invokes this library for a signed spending limit command and
uses the returned result to confirm the update or return a refusal.

### Business logic

```mermaid
flowchart TD
  decision{"Authority, lease and revisions valid?"} -->|Yes| accepted["Write the spending limit change"]
  decision -->|No| other["Refuse the limit change"]
```

- Spending limits are always integer amounts in euro cents.
- Membership history preparation starts a deadline that the final write must also meet.

[Limit configuration](src/README.md) · [Technical guide](README.robot.md)
