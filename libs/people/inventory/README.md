# Member access review

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [People and access](../README.md) › Member access review

**Reviewing a member's access and responsibilities before they leave**

An administrator opens a member's record for review → **Access, responsibilities and retained content are gathered from saved records** → The administrator reviews the result before removal

An administrator needs to see what a departing member can reach and what they are responsible
for. An overlooked grant or assistant could otherwise be missed during the handover.

## Where it fits

The server's member inventory route and the membership removal code use the inventory. It
returns access with its saved sources, giving the administrator a record to review before the
member leaves.

### Business logic

```mermaid
flowchart TD
  decision{"Has the permission update been confirmed?"} -->|Yes| accepted["Show the confirmed access state"]
  decision -->|No| other["Mark the change as pending"]
```

- A removal stays in the review until its permission update is confirmed.
- The person and each of their assistants are checked separately for the same resource.
- Retained content is summarised by totals and dates without disclosing private messages.

[Inventory sources](src/README.md) · [Technical guide](README.robot.md)
