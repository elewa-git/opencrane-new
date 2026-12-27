# Spending record checks

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Spending record checks

**Keeping AI spending records consistent**

Reservations and charge reports are recorded → **This package defines spending indexes and compares live rows with replayed rows** → Budget accounting uses the comparison during a rebuild

Budget owners rely on balances that match the recorded spending. A difference between live and
replayed rows shows that the two sets of figures disagree.

## Where it fits

The budget accounting rebuild uses the comparison to learn whether live and replayed records
match. Accounting also uses the table definitions to keep current amounts and separate charge
reports.

### Business logic

```mermaid
flowchart TD
  decision{"Do the saved values match?"} -->|Yes| accepted["The compared records agree"]
  decision -->|No| other["The compared records differ"]
```

- Every report about a charge stays separate so later evidence cannot hide a conflict
- Each permit has one current amount

[Spending table source](src/README.md) · [Technical guide](README.robot.md)
