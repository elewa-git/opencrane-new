# Charge review and resolution

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Charge review and resolution

**Reviewing charges that need an operator's decision**

An operator opens the list of charges → **Saved evidence and current access are checked** → The resolution is recorded and can be read back

An operator needs the original hold and the provider reports together before settling a charge.
Checking for newer spending changes prevents a resolution based on out-of-date evidence.

## Where it fits

The effects routes in the server app use this package when an administrator lists, opens or
resolves a charge. They receive the recorded evidence or saved resolution for the response.

### Business logic

```mermaid
flowchart TD
  decision{"Does one trusted record identify the change?"} -->|Yes| accepted["Return the saved resolution"]
  decision -->|No| other["Withhold the resolution"]
```

- Listing charges requires current admin permission.
- Access is checked again after a charge or resolution is loaded, even if the read failed.

[Charge review source](src/README.md) · [Accounting and charge list tests](test/README.md) · [Technical guide](README.robot.md)
