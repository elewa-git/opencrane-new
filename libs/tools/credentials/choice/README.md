# Choosing a tool account

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool credentials](../README.md) › Choosing a tool account

**Deciding which saved account a member's tool request may use**

A member has a tool grant and may have a saved account → **Membership, grants and account evidence are checked together** → The caller learns whether the selected account is ready

People change teams, lose grants and replace accounts. A fresh check stops an old selection
from being treated as current access.

## Where it fits

Server routes for a member's tools and account selection use this package, as does the personal
tool context in Models. They receive the selection or its availability, which informs what the
member sees or whether a turn can continue.

### Business logic

```mermaid
flowchart TD
  decision{"Is the matching account's token current?"} -->|Yes| accepted["Report the account as ready"]
  decision -->|No| other["Report that renewal is needed if eligible"]
```

- The saved account must match every part of the member's selection
- The latest matching grant or revocation decides access, including grants received through a
  team

[Selection and access checks](src/README.md) · [Technical guide](README.robot.md)
